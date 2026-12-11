# Machine coding: In-memory File System

"Ek chhota Unix-jaisa file system banao, sab memory mein" sunke lagta hai bas ek tree hai aur kuch `HashMap`. Tree toh hai, par interviewer jo cheezein dekhta hai wo tree ke **kinaaron** pe hain:

1. **Paths**: `../../x`, `/home//u1/`, `./a/../b`, aur root ke upar `..`. Agar har method apne tareeke se string split kar raha hai, toh kahin na kahin `..` galat resolve hoga.
2. **mv aur cp**: directory ko uske hi subtree mein move karna (`mv /a /a/b`) tree mein cycle bana deta hai aur poora subtree gayab ho jaata hai. `cp -r` ka copy shallow nikla toh copy badalne pe original bhi badal jaata hai.
3. **Destructive edge cases**: `rm -r /`, apni hi working directory delete karna, non-empty directory bina `-r` ke.
4. **Concurrency**: `mv` do directories ko ek saath badalta hai. Per-node locks lagaoge toh deadlock ka darwaza khul jaata hai.

Design ka dil **Composite pattern** hai ([lld-08](#/topic/lld-08)): `File` aur `Directory` ek `Node` base share karte hain, aur directory ka size apne children ka size jod ke nikalta hai. Ye chapter [lld-04](#/topic/lld-04) wale 90-minute process se poora solution banata hai; `Clock`, exceptions aur repository jaise tools ki detail [mc-02](#/topic/mc-02) mein hai, yahan sirf use karenge.

::: note
LeetCode pe "Design In-Memory File System" (588) naam ka ek premium problem hai, jo isi ka chhota roop hai (sirf ls, mkdir, file mein content jodna aur padhna). Machine-coding round mein scope kaafi bada hota hai: mv, cp, rm, relative paths, edge cases aur concurrency.
:::

## Problem statement

> Ek in-memory file system banao jo Unix jaisa behave kare. Users commands chalayenge (ya methods call karenge): directories banana, files mein likhna aur padhna, list karna, move/copy/delete, `cd` aur `pwd`, kisi directory ka total size, aur naam ke pattern se files dhoondhna. Kai users ek saath ek hi file system pe kaam kar sakte hain.

### Must-haves

1. **`mkdir`**: parent hona chahiye; `mkdir -p` beech ki saari missing directories bana de aur existing pe chup rahe.
2. **`ls`**: directory ke children **sorted**, directories ke aage `/`. File pe `ls` sirf us file ka naam dikhaye.
3. **Files**: `touch` (khaali file, ya existing ka modified time update), `write` (overwrite), `append`, `cat`.
4. **`rm`**: file delete; directory ke liye non-empty ho toh `-r` zaroori. `/` kabhi delete nahi.
5. **`mv` aur `cp`**: file aur directory dono. Destination existing directory ho toh uske andar, warna naya naam (rename). `cp -r` **deep copy**.
6. **`cd` / `pwd`**: absolute (`/a/b`) aur relative (`.`, `..`, `x/y`) paths; path normalisation (`//`, trailing `/`, `..` root ke upar root hi rehta hai).
7. **`du`**: file ya poore subtree ka size (bytes), recursive.
8. **`find`**: subtree mein naam ke simple glob se (`*.txt`, `M??n.*`).
9. **Errors**: specific exceptions (no such file, not a directory, is a directory, already exists, directory not empty, invalid name, illegal operation).
10. **Concurrency**: kai sessions ek saath ek tree pe; koi update kho na jaaye, koi reader adha-badla tree na dekhe.

### Good-to-haves

- File metadata: created / modified time (injected `Clock` se), `stat` command.
- Content search (`grep`).
- Owner aur permissions (simple rwx).
- Symlinks.

### Interface

Method calls `FileSystem` pe (paths pehle se `FsPath` mein parse kiye hue), aur ek `Shell` jo command line leta hai, jaise terminal:

```text
mkdir [-p] <path>          ls [<path>]            cd <path>        pwd
touch <path>               write <path> <text>    append <path> <text>     cat <path>
rm [-r] <path>             mv <src> <dst>         cp [-r] <src> <dst>      rename <path> <newName>
du <path>                  find <path> <glob>     grep <path> <text>       stat <path>
```

`write` aur `append` shell ke `echo text > file` aur `echo text >> file` jaise hain: text ke baad newline jodte hain.

## Clarifying questions

| Question | Humara assumption |
|---|---|
| Path ka format? | Unix: `/` separator, `/` se shuru = absolute, warna session ki working directory se relative. `.`, `..`, `//` aur trailing `/` normalise. Root ke upar `..` = root. |
| Case-sensitive naam? | Haan. `ls` `String` ke natural order mein (uppercase pehle: `README.md` `a.txt` se pehle). |
| Content kis type ka? | Text (`String`). Size = UTF-8 bytes. Binary content out of scope. |
| `write` ka parent na ho toh? | `NoSuchFileException`. Sirf `mkdir -p` beech ki directories banata hai. |
| `rm` empty directory pe bina `-r`? | Allowed (jaise `rmdir`). Non-empty ho toh `-r` chahiye. |
| Apni working directory (ya uska ancestor) delete? | Is session ke liye reject. Doosre session ka cwd delete ho sakta hai; uske agle relative command pe `NoSuchFileException`. |
| `mv`/`cp` ka destination existing **file** ho toh? | `AlreadyExistsException`. Chupchaap overwrite nahi (`-f` flag extension hai). |
| `cp` directory pe bina `-r`? | Reject, jaise Unix. Copy ke timestamps naye. |
| `du` mein directory ka apna size? | 0. Sirf files ke bytes jodte hain. |
| `find` kis pe match karta hai? | Sirf naam pe (path pe nahi), `*` aur `?`. Output pre-order, sorted. |
| Ek saath kitne users? | Kai sessions, har ek ka apna cwd, ek shared tree. |
| Persistence? | Nahi, in-memory. Restart pe sab gaya. |
| Permissions, symlinks? | Out of scope; extensions mein. |

::: tip
"Destination existing file ho toh?" ye sawaal zaroor poocho. Unix `mv` chupchaap overwrite kar deta hai, aur interviewer dekhna chahta hai ki tum ye decision explicitly lete ho ya code jo bhi kare use hi sahi maan lete ho.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `FsPath` | Value object (record) | Raw string ko parse + normalise karna; `parent`, `child`, `name`, `startsWith` |
| `Node` | Abstract base (Composite component) | Naam, `createdAt`, `modifiedAt`; `size()` aur `copy()` ka contract |
| `FileNode` | Leaf | Content aur uske bytes |
| `Directory` | Composite | Children ka `TreeMap`; recursive size aur deep copy |
| `FileSystem` | Service | Root, `Clock`, ek `ReentrantReadWriteLock`; saare operations aur path walking |
| `Shell` | Session + command parser | Working directory, `cd`/`pwd`, cwd-delete guard, `exec(line)` |
| `Glob` | Utility | `*` / `?` wildcard matching |
| `FsException` + 7 subclasses | Exceptions | Har failure ka apna type |
| `MutableClock` | Clock (demo) | Haath se aage badhne wala time |

```mermaid
classDiagram
    class Node
    <<abstract>> Node
    Node <|-- FileNode
    Node <|-- Directory
    Directory "1" o-- "0..*" Node : children
    FileSystem "1" *-- "1" Directory : root
    FileSystem --> Clock
    FileSystem ..> FsPath : walks
    FileSystem ..> Glob : find
    FileSystem ..> FsException : throws
    Shell "0..*" --> "1" FileSystem
    Shell --> FsPath : cwd
```

`FileSystem` tree ka maalik hai: koi bhi `Node` bahar nahi jaata, bahar sirf `String`, `List<String>` aur `long` jaate hain. Isliye lock ka contract simple hai: tree ko jo bhi chhoota hai wo `FileSystem` ke andar, lock ke saath chhoota hai.

## Design decisions and patterns

### 1. Composite: `Node`, `FileNode`, `Directory`

File aur directory dono ka naam hai, timestamps hain, size hai, copy ho sakte hain. Isliye ek abstract `Node` ([Composite](#/topic/lld-08)):

- `size()`: file apne bytes deti hai, directory apne children ka `size()` jodti hai. Caller ko farak nahi padta ki node file hai ya directory: `du` dono pe ek hi call.
- `copy(newName, now)`: file content copy karti hai, directory har child ka `copy` call karti hai. Deep copy apne aap recursion se.

`Node` ko `sealed` rakha (`permits FileNode, Directory`): compiler jaanta hai sirf do types hain, toh `instanceof` pattern matching ke branches poore hain. Symlink jodna ho toh `permits` mein ek naam aur ek class.

::: interview
"`isDirectory()` boolean flag wali ek hi `Node` class kyun nahi?" Jawab: tab har node mein `content` aur `children` dono fields honge, aur har method mein `if (isDirectory)`. File pe galti se `children.put` ho sakta hai. Composite mein file ke paas children hain hi nahi, toh wo bug type system hi rok deta hai.
:::

### 2. Children ek `TreeMap` mein

`ls` ko sorted output chahiye. `TreeMap<String, Node>` mein children hamesha sorted rehte hain: `ls` O(k), lookup/insert O(log k). Alternative `HashMap` + har `ls` pe sort: lookup O(1), `ls` O(k log k). Directories mein aam taur pe kuch hundred entries hoti hain, dono theek; `TreeMap` se code chhota aur output deterministic (demo ke liye zaroori). Isi wajah se `find` ka pre-order walk bhi sorted nikalta hai.

Dhyan do ki ye tree asal mein path segments ka **trie** hai ([dsa-23](#/topic/dsa-23)): har directory ek trie node, har segment ek edge.

### 3. `FsPath`: path ek value object, string nahi

Path parsing ek hi jagah: `FsPath.parse(raw, cwd)`. Ye stack se normalise karta hai (wahi trick jo "Simplify Path" mein hai, [dsa-10](#/topic/dsa-10)):

- `/` se shuru ho toh khaali stack, warna cwd ke parts se shuru.
- Khaali segment (`//`, trailing `/`) aur `.`: skip.
- `..`: `pollLast()`. Stack khaali ho (root) toh kuch nahi hota, isliye root ke upar `..` root hi rehta hai.
- Baaki: push.

Iske baad poore `FileSystem` mein sirf **absolute, normalised** `FsPath` ghoomta hai. `startsWith` list ke prefix pe kaam karta hai, string prefix pe nahi: `/ab` string ke hisaab se `/a` se shuru hota hai, par path ke hisaab se nahi. Ye bug string-based code mein bahut common hai.

`checkName` naye naam validate karta hai (`rename` aur `child`): khaali, `.`, `..` ya `/` wala naam `InvalidPathException`.

### 4. `Shell` alag, `FileSystem` alag

Working directory **session** ki property hai, file system ki nahi. Do terminals ek hi disk pe alag-alag directories mein ho sakte hain. Agar `cwd` `FileSystem` ka field hota, toh ek thread ka `cd` doosre ke relative paths badal deta. Isliye:

- `FileSystem`: shared, thread-safe, sirf absolute paths samajhta hai.
- `Shell`: ek user/thread ka, thread-safe nahi (zaroorat nahi), relative paths resolve karta hai, commands parse karta hai.

Command parsing bhi `Shell` mein hai, `FileSystem` mein nahi. Kal REST API ya doosra command format aaye toh `FileSystem` untouched.

### 5. Specific exceptions

`FsException` base, aur saat subclasses: `NoSuchFileException`, `NotADirectoryException`, `IsADirectoryException`, `AlreadyExistsException`, `DirectoryNotEmptyException`, `InvalidPathException`, `IllegalOperationException`. Caller "file nahi hai toh bana do" jaisa decision type se le sakta hai, message parse karke nahi. Messages Unix jaise: path + reason. (`java.nio.file` mein milte-julte naam ke classes hain, jaise `NoSuchFileException`; ye humare apne nested classes hain, aur `java.nio.file` import hi nahi kiya, toh koi takraav nahi.)

### 6. `mv`, `cp`, `rename`: ek hi `place` method

Teeno ka kaam same hai: source node uthao, target path pe rakho. Farak sirf do flags ka: move ya copy, aur target "exact" hai (rename) ya "directory ho toh andar" (mv/cp). Checks is order mein:

1. Source root hai? Reject.
2. Source hai? Directory hai aur `-r` nahi? Reject.
3. Target nikalo: destination existing directory ho toh `dst/srcName`, warna `dst`.
4. Target == source? Reject.
5. Source directory hai aur target uske subtree mein (`target.startsWith(src)`)? Reject. Ye ek O(depth) path-prefix check hai, tree search nahi.
6. Target ka parent directory hai aur target pe pehle se kuch nahi?
7. Tab tree badlo: move = purane parent se hatao, naam badlo, naye parent mein daalo. Copy = `node.copy()` naye parent mein.

Saare checks aur badlaav **ek hi write lock** ke andar, toh check aur change ke beech koi aur thread tree nahi badal sakta.

### 7. Ek read-write lock poore tree pe

Reads (`ls`, `cat`, `du`, `find`, `grep`, `stat`, `cd` ka check) read lock lete hain: kai saath chal sakte hain. Writes (`mkdir`, `touch`, `write`, `rm`, `mv`, `cp`, `rename`) write lock: ek waqt pe ek, aur us dauraan koi reader nahi. Per-node locks kyun nahi, ye neeche Concurrency section mein.

### 8. Injected `Clock`

Har write `clock.instant()` **ek baar** padhta hai aur wahi `now` sab jagah lagata hai (naya node, parent ka `modifiedAt`). Demo mein `MutableClock` se 5 minute aage badhate hain aur `stat` mein `created` aur `modified` ka farak dikhta hai, bina `sleep` ke ([mc-02](#/topic/mc-02)).

### Jo humne jaan-boojh ke nahi kiya

- **Node mein full path store karna**: `mv /a /b` pe `/a` ke neeche ke **har** node ka path rewrite karna padta. Node sirf apna naam jaanta hai; path traversal se banta hai.
- **Parent pointers**: `..` hum lexically (path pe) resolve karte hain, aur har operation ke paas path hai hi, toh parent `dir(p.parent())` se mil jaata hai. Parent pointer ek aur cheez hai jise `mv` pe sync rakhna padta. (Cached directory sizes chahiye hon toh parent pointers kaam aate hain; Extension 5.)
- **Per-node locks**: deadlock-prone (neeche detail).
- **Har command ki alag `Command` class**: 15 commands ke liye ek `switch` 90 minute mein kaafi hai. Undo/history chahiye toh Command pattern (Extension 4).
- **Singleton `FileSystem`**: `main` mein ek instance banake `Shell` ko inject. Tests mein naya instance, koi global state nahi.

### SOLID notes

- **SRP**: parsing/normalisation `FsPath` mein, size/copy ka recursion nodes mein, rules aur locking `FileSystem` mein, cwd aur command parsing `Shell` mein, wildcard `Glob` mein.
- **OCP**: naya node type (symlink) = nayi `Node` subclass + `permits` mein naam; `du`, `cp` jaise callers `size()`/`copy()` hi bulate hain.
- **LSP**: `FileNode` aur `Directory` dono `size()` aur `copy()` ka same contract nibhaate hain: bytes, aur ek independent copy.
- **DIP**: `FileSystem` `Clock` abstraction leta hai, concrete clock `main` chunta hai.

## Java code

Poora solution ek file mein. Demo ek `Shell` se commands chalata hai, jaise terminal mein type kiye hon; har command `$ ` ke saath print hota hai aur uske neeche output ya exception.

```java run
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;
import java.util.function.*;

public class Main {
    // ========== a clock you move by hand (demo/tests only) ==========
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        synchronized void advance(Duration d) { now = now.plus(d); }

        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
    }

    // ========== errors: one type per failure a caller may want to handle differently ==========
    static class FsException extends RuntimeException {
        FsException(String message) { super(message); }
    }
    static class NoSuchFileException extends FsException {
        NoSuchFileException(FsPath p) { super(p + ": no such file or directory"); }
    }
    static class NotADirectoryException extends FsException {
        NotADirectoryException(FsPath p) { super(p + ": not a directory"); }
    }
    static class IsADirectoryException extends FsException {
        IsADirectoryException(FsPath p, String hint) { super(p + ": is a directory" + hint); }
    }
    static class AlreadyExistsException extends FsException {
        AlreadyExistsException(FsPath p) { super(p + ": already exists"); }
    }
    static class DirectoryNotEmptyException extends FsException {
        DirectoryNotEmptyException(FsPath p) { super(p + ": directory not empty (use -r)"); }
    }
    static class InvalidPathException extends FsException {
        InvalidPathException(String message) { super(message); }
    }
    static class IllegalOperationException extends FsException {
        IllegalOperationException(String message) { super(message); }
    }

    // ========== value object: an absolute, normalised path ==========
    record FsPath(List<String> parts) {
        static final FsPath ROOT = new FsPath(List.of());

        FsPath { parts = List.copyOf(parts); }

        // Absolute ("/a/b") or relative to cwd ("../x"). Drops "." and empty segments; ".." at the root stays at the root.
        static FsPath parse(String raw, FsPath cwd) {
            if (raw == null || raw.isBlank()) throw new InvalidPathException("empty path");
            Deque<String> stack = new ArrayDeque<>(raw.startsWith("/") ? List.of() : cwd.parts);
            for (String seg : raw.split("/")) {
                if (seg.isEmpty() || seg.equals(".")) continue;
                if (seg.equals("..")) stack.pollLast();           // no-op when already at the root
                else stack.addLast(seg);
            }
            return new FsPath(new ArrayList<>(stack));
        }

        static String checkName(String name) {
            if (name == null || name.isEmpty() || name.equals(".") || name.equals("..") || name.contains("/"))
                throw new InvalidPathException("invalid name: '" + name + "'");
            return name;
        }

        boolean isRoot() { return parts.isEmpty(); }
        String name() { return parts.get(parts.size() - 1); }
        FsPath parent() { return isRoot() ? this : new FsPath(parts.subList(0, parts.size() - 1)); }

        FsPath child(String name) {
            List<String> p = new ArrayList<>(parts);
            p.add(checkName(name));
            return new FsPath(p);
        }

        boolean startsWith(FsPath other) {
            return parts.size() >= other.parts.size() && parts.subList(0, other.parts.size()).equals(other.parts);
        }

        @Override public String toString() { return "/" + String.join("/", parts); }
    }

    // ========== Composite: a directory holds nodes, a file is a leaf ==========
    // All fields are guarded by the FileSystem's read-write lock, so they need no locking of their own.
    static abstract sealed class Node permits FileNode, Directory {
        String name;
        final Instant createdAt;
        Instant modifiedAt;

        Node(String name, Instant now) { this.name = name; this.createdAt = now; this.modifiedAt = now; }

        abstract long size();                              // bytes; a directory adds up its subtree
        abstract Node copy(String newName, Instant now);   // deep copy
        abstract String type();
    }

    static final class FileNode extends Node {
        private String content = "";
        private long bytes;

        FileNode(String name, Instant now) { super(name, now); }

        String read() { return content; }

        void write(String text, Instant now) {
            content = text;
            bytes = text.getBytes(StandardCharsets.UTF_8).length;
            modifiedAt = now;
        }

        void append(String text, Instant now) { write(content + text, now); }

        @Override long size() { return bytes; }
        @Override String type() { return "file"; }

        @Override Node copy(String newName, Instant now) {
            FileNode f = new FileNode(newName, now);
            f.write(content, now);
            return f;
        }
    }

    static final class Directory extends Node {
        private final TreeMap<String, Node> children = new TreeMap<>();   // sorted, so ls needs no sort

        Directory(String name, Instant now) { super(name, now); }

        Node child(String name) { return children.get(name); }
        Collection<Node> children() { return children.values(); }
        boolean isEmpty() { return children.isEmpty(); }

        void add(Node n, Instant now) { children.put(n.name, n); modifiedAt = now; }
        void remove(String name, Instant now) { children.remove(name); modifiedAt = now; }

        @Override long size() {
            long total = 0;
            for (Node c : children.values()) total += c.size();      // recursion = Composite
            return total;
        }

        @Override String type() { return "dir"; }

        @Override Node copy(String newName, Instant now) {
            Directory d = new Directory(newName, now);
            for (Node c : children.values()) d.add(c.copy(c.name, now), now);
            return d;
        }
    }

    // ========== glob matching: '*' = any run of characters, '?' = exactly one ==========
    static final class Glob {
        private Glob() {}

        static boolean matches(String name, String glob) {
            int n = 0, g = 0, star = -1, mark = 0;
            while (n < name.length()) {
                if (g < glob.length() && (glob.charAt(g) == '?' || glob.charAt(g) == name.charAt(n))) {
                    n++; g++;
                } else if (g < glob.length() && glob.charAt(g) == '*') {
                    star = g++;                     // remember the star, first let it match nothing
                    mark = n;
                } else if (star != -1) {
                    g = star + 1;                   // backtrack: the star eats one more character
                    n = ++mark;
                } else {
                    return false;
                }
            }
            while (g < glob.length() && glob.charAt(g) == '*') g++;
            return g == glob.length();
        }
    }

    // ========== the tree + one read-write lock ==========
    static final class FileSystem {
        private final Clock clock;
        private final Directory root;
        private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();

        FileSystem(Clock clock) {
            this.clock = clock;
            this.root = new Directory("", clock.instant());
        }

        // ----- reads: many threads at once -----
        List<String> ls(FsPath p) {
            return readLocked(() -> {
                Node n = lookup(p);
                if (!(n instanceof Directory d)) return List.of(n.name);        // ls on a file shows the file
                List<String> out = new ArrayList<>();
                for (Node c : d.children()) out.add(c instanceof Directory ? c.name + "/" : c.name);
                return out;
            });
        }

        String cat(FsPath p) { return readLocked(() -> file(p).read()); }
        long du(FsPath p) { return readLocked(() -> lookup(p).size()); }

        String stat(FsPath p) {
            return readLocked(() -> {
                Node n = lookup(p);
                return n.type() + " " + p + " size=" + n.size() + " created=" + n.createdAt + " modified=" + n.modifiedAt;
            });
        }

        void requireDirectory(FsPath p) { readLocked(() -> dir(p)); }

        List<String> find(FsPath start, String glob) {
            return readLocked(() -> {
                List<String> out = new ArrayList<>();
                walk(start, lookup(start), (path, node) -> {
                    if (!path.isRoot() && Glob.matches(node.name, glob)) out.add(path.toString());
                });
                return out;
            });
        }

        List<String> grep(FsPath start, String text) {
            return readLocked(() -> {
                List<String> out = new ArrayList<>();
                walk(start, lookup(start), (path, node) -> {
                    if (node instanceof FileNode f && f.read().contains(text)) out.add(path.toString());
                });
                return out;
            });
        }

        // ----- writes: one thread at a time, and no reader sees a half-done change -----
        void mkdir(FsPath p, boolean parents) {
            writeLocked(() -> {
                Instant now = clock.instant();
                if (!parents) {
                    if (p.isRoot()) throw new AlreadyExistsException(p);
                    Directory parent = dir(p.parent());
                    if (parent.child(p.name()) != null) throw new AlreadyExistsException(p);
                    parent.add(new Directory(p.name(), now), now);
                    return;
                }
                Directory cur = root;                      // mkdir -p: create what is missing, accept what exists
                FsPath at = FsPath.ROOT;
                for (String seg : p.parts()) {
                    at = at.child(seg);
                    Node next = cur.child(seg);
                    if (next == null) {
                        next = new Directory(seg, now);
                        cur.add(next, now);
                    }
                    if (!(next instanceof Directory d)) throw new NotADirectoryException(at);
                    cur = d;
                }
            });
        }

        void touch(FsPath p) {
            writeLocked(() -> {
                Instant now = clock.instant();
                Node n = p.isRoot() ? root : dir(p.parent()).child(p.name());
                if (n != null) n.modifiedAt = now;                               // exists: bump the time only
                else dir(p.parent()).add(new FileNode(p.name(), now), now);
            });
        }

        void write(FsPath p, String text, boolean append) {
            writeLocked(() -> {
                Instant now = clock.instant();
                if (p.isRoot()) throw new IsADirectoryException(p, "");
                Directory parent = dir(p.parent());
                Node n = parent.child(p.name());
                if (n == null) {
                    n = new FileNode(p.name(), now);
                    parent.add(n, now);
                }
                if (!(n instanceof FileNode f)) throw new IsADirectoryException(p, "");
                if (append) f.append(text, now); else f.write(text, now);
            });
        }

        void rm(FsPath p, boolean recursive) {
            writeLocked(() -> {
                if (p.isRoot()) throw new IllegalOperationException("cannot remove /");
                Directory parent = dir(p.parent());
                Node n = parent.child(p.name());
                if (n == null) throw new NoSuchFileException(p);
                if (n instanceof Directory d && !d.isEmpty() && !recursive) throw new DirectoryNotEmptyException(p);
                parent.remove(p.name(), clock.instant());
            });
        }

        void mv(FsPath src, FsPath dst) { writeLocked(() -> place(src, dst, true, true, false)); }
        void cp(FsPath src, FsPath dst, boolean recursive) { writeLocked(() -> place(src, dst, false, recursive, false)); }
        void rename(FsPath p, String newName) { writeLocked(() -> place(p, p.parent().child(newName), true, true, true)); }

        // mv / cp / rename. Runs under the write lock, so every check below still holds when we change the tree.
        private void place(FsPath src, FsPath dst, boolean move, boolean recursive, boolean exactTarget) {
            String verb = move ? "move" : "copy";
            if (src.isRoot()) throw new IllegalOperationException("cannot " + verb + " /");
            Node node = lookup(src);
            if (node instanceof Directory && !recursive) throw new IsADirectoryException(src, " (use -r)");
            // "mv a.txt docs" means docs/a.txt when docs is an existing directory
            FsPath target = !exactTarget && lookupOrNull(dst) instanceof Directory ? dst.child(src.name()) : dst;
            if (target.equals(src)) throw new IllegalOperationException(src + " and " + target + " are the same path");
            if (node instanceof Directory && target.startsWith(src))
                throw new IllegalOperationException("cannot " + verb + " " + src + " into its own subtree " + target);
            Directory targetParent = dir(target.parent());
            if (targetParent.child(target.name()) != null) throw new AlreadyExistsException(target);
            Instant now = clock.instant();
            if (move) {
                dir(src.parent()).remove(node.name, now);
                node.name = target.name();
                targetParent.add(node, now);
            } else {
                targetParent.add(node.copy(target.name(), now), now);   // deep copy; the source is untouched
            }
        }

        // ----- path walking (callers already hold a lock) -----
        private Node lookupOrNull(FsPath p) {
            Node cur = root;
            FsPath at = FsPath.ROOT;
            for (String seg : p.parts()) {
                if (!(cur instanceof Directory d)) throw new NotADirectoryException(at);
                cur = d.child(seg);
                if (cur == null) return null;
                at = at.child(seg);
            }
            return cur;
        }

        private Node lookup(FsPath p) {
            Node n = lookupOrNull(p);
            if (n == null) throw new NoSuchFileException(p);
            return n;
        }

        private Directory dir(FsPath p) {
            if (lookup(p) instanceof Directory d) return d;
            throw new NotADirectoryException(p);
        }

        private FileNode file(FsPath p) {
            if (lookup(p) instanceof FileNode f) return f;
            throw new IsADirectoryException(p, "");
        }

        private void walk(FsPath path, Node node, BiConsumer<FsPath, Node> visit) {   // pre-order, sorted
            visit.accept(path, node);
            if (node instanceof Directory d)
                for (Node c : d.children()) walk(path.child(c.name), c, visit);
        }

        private <T> T readLocked(Supplier<T> op) {
            lock.readLock().lock();
            try { return op.get(); } finally { lock.readLock().unlock(); }
        }

        private void writeLocked(Runnable op) {
            lock.writeLock().lock();
            try { op.run(); } finally { lock.writeLock().unlock(); }
        }
    }

    // ========== one terminal session: owns the working directory, parses commands ==========
    // Not thread-safe by design: each user/thread gets its own Shell; they share one FileSystem.
    static final class Shell {
        private final FileSystem fs;
        private FsPath cwd = FsPath.ROOT;

        Shell(FileSystem fs) { this.fs = fs; }

        FsPath resolve(String raw) { return FsPath.parse(raw, cwd); }
        String pwd() { return cwd.toString(); }

        void cd(String raw) {
            FsPath p = resolve(raw);
            fs.requireDirectory(p);
            cwd = p;
        }

        void rm(String raw, boolean recursive) {
            FsPath p = resolve(raw);
            if (!p.isRoot() && cwd.startsWith(p))
                throw new IllegalOperationException("cannot remove " + p + ": working directory " + cwd + " is inside it");
            fs.rm(p, recursive);
        }

        // Runs one command line and returns what a terminal would print ("" for silent commands).
        String exec(String line) {
            String[] t = line.trim().split("\\s+");
            boolean flag = t.length > 1 && (t[1].equals("-p") || t[1].equals("-r"));
            int a = flag ? 2 : 1;                                    // index of the first operand
            return switch (t[0]) {
                case "pwd" -> pwd();
                case "cd" -> { cd(arg(t, 1)); yield ""; }
                case "ls" -> String.join(" ", fs.ls(resolve(t.length > 1 ? t[1] : ".")));
                case "mkdir" -> { fs.mkdir(resolve(arg(t, a)), flag); yield ""; }
                case "touch" -> { fs.touch(resolve(arg(t, 1))); yield ""; }
                case "write", "append" -> {                          // like echo text > file / >> file
                    String[] w = line.trim().split("\\s+", 3);
                    fs.write(resolve(arg(w, 1)), arg(w, 2) + "\n", t[0].equals("append"));
                    yield "";
                }
                case "cat" -> fs.cat(resolve(arg(t, 1))).stripTrailing();
                case "rm" -> { rm(arg(t, a), flag); yield ""; }
                case "mv" -> { fs.mv(resolve(arg(t, 1)), resolve(arg(t, 2))); yield ""; }
                case "cp" -> { fs.cp(resolve(arg(t, a)), resolve(arg(t, a + 1)), flag); yield ""; }
                case "rename" -> { fs.rename(resolve(arg(t, 1)), arg(t, 2)); yield ""; }
                case "du" -> String.valueOf(fs.du(resolve(arg(t, 1))));
                case "stat" -> fs.stat(resolve(arg(t, 1)));
                case "find" -> String.join("\n", fs.find(resolve(arg(t, 1)), arg(t, 2)));
                case "grep" -> {
                    String[] g = line.trim().split("\\s+", 3);
                    yield String.join("\n", fs.grep(resolve(arg(g, 1)), arg(g, 2)));
                }
                default -> throw new IllegalOperationException("unknown command: " + t[0]);
            };
        }

        private static String arg(String[] t, int i) {
            if (i >= t.length) throw new IllegalOperationException(t[0] + ": missing operand");
            return t[i];
        }
    }

    // ========== driver ==========
    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-11T09:00:00Z"), ZoneOffset.UTC);
        FileSystem fs = new FileSystem(clock);
        Shell sh = new Shell(fs);

        System.out.println("-- build a tree: mkdir -p, write, append, touch, ls");
        run(sh, "mkdir -p /home/u1/docs");
        run(sh, "mkdir -p /home/u1/src/app");
        run(sh, "cd /home/u1");
        run(sh, "pwd");
        run(sh, "write docs/todo.txt fix bug");
        clock.advance(Duration.ofMinutes(5));
        run(sh, "append docs/todo.txt ship it");
        run(sh, "cat docs/todo.txt");
        run(sh, "touch docs/empty.md");
        run(sh, "write src/app/Main.java class Main {}");
        run(sh, "write src/app/README.md build with javac");
        run(sh, "ls");
        run(sh, "ls docs");
        run(sh, "ls docs/todo.txt");

        System.out.println("-- relative paths and normalisation");
        run(sh, "cd src/./app/../app");
        run(sh, "pwd");
        run(sh, "cd ../../../../../..");
        run(sh, "pwd");
        run(sh, "cd /home//u1/");
        run(sh, "pwd");

        System.out.println("-- size, find, grep, stat");
        run(sh, "du docs/todo.txt");
        run(sh, "du .");
        run(sh, "find / *.md");
        run(sh, "find . M??n.*");
        run(sh, "grep / bug");
        run(sh, "stat docs/todo.txt");
        run(sh, "stat docs");

        System.out.println("-- cp -r is a deep copy, mv moves or renames");
        clock.advance(Duration.ofMinutes(5));
        run(sh, "cp -r src backup");
        run(sh, "write backup/app/Main.java class Main { int x; }");
        run(sh, "cat src/app/Main.java");
        run(sh, "du backup");
        run(sh, "mv docs/todo.txt src");
        run(sh, "ls src");
        run(sh, "mv src/todo.txt docs/tasks.txt");
        run(sh, "rename docs/tasks.txt done.txt");
        run(sh, "ls docs");

        System.out.println("-- rm");
        run(sh, "rm backup");
        run(sh, "rm -r backup");
        run(sh, "rm docs/empty.md");
        run(sh, "ls");

        System.out.println("-- edge cases");
        run(sh, "cd /nope");
        run(sh, "ls docs/done.txt/x");
        run(sh, "cat docs");
        run(sh, "write docs hello");
        run(sh, "mkdir /a/b/c");
        run(sh, "mkdir docs");
        run(sh, "mkdir -p docs/done.txt/x");
        run(sh, "mv /home/u1 /home/u1/src/app");
        run(sh, "cp -r /home /home/u1/src");
        run(sh, "cp src /tmp");
        run(sh, "mv docs /home/u1");
        run(sh, "cp src/app/Main.java src/app/README.md");
        run(sh, "rm -r /");
        run(sh, "rm -r /home");
        run(sh, "rename docs/done.txt a/b");
        run(sh, "mv docs/done.txt");
        run(sh, "chmod 777 docs");

        System.out.println("-- concurrency: 8 threads, one shared tree");
        concurrencyDemo(fs);
    }

    static void concurrencyDemo(FileSystem fs) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> results = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                int id = t;
                results.add(pool.submit(() -> {
                    Shell sh = new Shell(fs);                         // each thread is its own terminal
                    start.await();
                    for (int i = 0; i < 250; i++) {
                        sh.exec("mkdir -p /load/d" + (i % 10));       // all threads race on the same 10 dirs
                        sh.exec("write /load/d" + (i % 10) + "/f-" + id + "-" + i + ".txt 0123456789");
                        sh.exec("append /load/log.txt x");            // shared file: lost appends would show up
                    }
                    return null;
                }));
            }
            start.countDown();
        }
        for (Future<?> f : results) f.get();                          // rethrows if any thread failed
        FsPath load = FsPath.parse("/load", FsPath.ROOT);
        System.out.println("files created: " + fs.find(load, "f-*.txt").size());
        System.out.println("ls /load: " + String.join(" ", fs.ls(load)));
        System.out.println("du /load: " + fs.du(load) + " (2000 x 11 + log " + fs.du(load.child("log.txt")) + ")");

        // Eight threads try to move the same file: the write lock makes check-and-move atomic.
        Shell setup = new Shell(fs);
        setup.exec("mkdir /race");
        setup.exec("write /race/item payload");
        AtomicInteger moved = new AtomicInteger(), missing = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                int id = t;
                pool.submit(() -> {
                    go.await();
                    try {
                        new Shell(fs).exec("mv /race/item /race/won-by-" + id);
                        moved.incrementAndGet();
                    } catch (NoSuchFileException e) {
                        missing.incrementAndGet();
                    }
                    return null;
                });
            }
            go.countDown();
        }
        System.out.println("mv race: " + moved.get() + " moved, " + missing.get() + " NoSuchFileException, entries in /race: "
                + fs.ls(FsPath.parse("/race", FsPath.ROOT)).size());
    }

    static void run(Shell sh, String line) {
        System.out.println("$ " + line);
        try {
            String out = sh.exec(line);
            if (!out.isEmpty()) System.out.println(out);
        } catch (FsException e) {
            System.out.println(e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }
}
```

```output
-- build a tree: mkdir -p, write, append, touch, ls
$ mkdir -p /home/u1/docs
$ mkdir -p /home/u1/src/app
$ cd /home/u1
$ pwd
/home/u1
$ write docs/todo.txt fix bug
$ append docs/todo.txt ship it
$ cat docs/todo.txt
fix bug
ship it
$ touch docs/empty.md
$ write src/app/Main.java class Main {}
$ write src/app/README.md build with javac
$ ls
docs/ src/
$ ls docs
empty.md todo.txt
$ ls docs/todo.txt
todo.txt
-- relative paths and normalisation
$ cd src/./app/../app
$ pwd
/home/u1/src/app
$ cd ../../../../../..
$ pwd
/
$ cd /home//u1/
$ pwd
/home/u1
-- size, find, grep, stat
$ du docs/todo.txt
16
$ du .
47
$ find / *.md
/home/u1/docs/empty.md
/home/u1/src/app/README.md
$ find . M??n.*
/home/u1/src/app/Main.java
$ grep / bug
/home/u1/docs/todo.txt
$ stat docs/todo.txt
file /home/u1/docs/todo.txt size=16 created=2026-12-11T09:00:00Z modified=2026-12-11T09:05:00Z
$ stat docs
dir /home/u1/docs size=16 created=2026-12-11T09:00:00Z modified=2026-12-11T09:05:00Z
-- cp -r is a deep copy, mv moves or renames
$ cp -r src backup
$ write backup/app/Main.java class Main { int x; }
$ cat src/app/Main.java
class Main {}
$ du backup
39
$ mv docs/todo.txt src
$ ls src
app/ todo.txt
$ mv src/todo.txt docs/tasks.txt
$ rename docs/tasks.txt done.txt
$ ls docs
done.txt empty.md
-- rm
$ rm backup
DirectoryNotEmptyException - /home/u1/backup: directory not empty (use -r)
$ rm -r backup
$ rm docs/empty.md
$ ls
docs/ src/
-- edge cases
$ cd /nope
NoSuchFileException - /nope: no such file or directory
$ ls docs/done.txt/x
NotADirectoryException - /home/u1/docs/done.txt: not a directory
$ cat docs
IsADirectoryException - /home/u1/docs: is a directory
$ write docs hello
IsADirectoryException - /home/u1/docs: is a directory
$ mkdir /a/b/c
NoSuchFileException - /a/b: no such file or directory
$ mkdir docs
AlreadyExistsException - /home/u1/docs: already exists
$ mkdir -p docs/done.txt/x
NotADirectoryException - /home/u1/docs/done.txt: not a directory
$ mv /home/u1 /home/u1/src/app
IllegalOperationException - cannot move /home/u1 into its own subtree /home/u1/src/app/u1
$ cp -r /home /home/u1/src
IllegalOperationException - cannot copy /home into its own subtree /home/u1/src/home
$ cp src /tmp
IsADirectoryException - /home/u1/src: is a directory (use -r)
$ mv docs /home/u1
IllegalOperationException - /home/u1/docs and /home/u1/docs are the same path
$ cp src/app/Main.java src/app/README.md
AlreadyExistsException - /home/u1/src/app/README.md: already exists
$ rm -r /
IllegalOperationException - cannot remove /
$ rm -r /home
IllegalOperationException - cannot remove /home: working directory /home/u1 is inside it
$ rename docs/done.txt a/b
InvalidPathException - invalid name: 'a/b'
$ mv docs/done.txt
IllegalOperationException - mv: missing operand
$ chmod 777 docs
IllegalOperationException - unknown command: chmod
-- concurrency: 8 threads, one shared tree
files created: 2000
ls /load: d0/ d1/ d2/ d3/ d4/ d5/ d6/ d7/ d8/ d9/ log.txt
du /load: 26000 (2000 x 11 + log 4000)
mv race: 1 moved, 7 NoSuchFileException, entries in /race: 1
```

Output check karo:

- **Sizes**: `todo.txt` = "fix bug\n" (8) + "ship it\n" (8) = 16 bytes. `du .` (`/home/u1`) = 16 + `Main.java` "class Main {}\n" (14) + `README.md` "build with javac\n" (17) = 47. Khaali `empty.md` 0. Copy wale `Main.java` mein "class Main { int x; }\n" (22) + `README.md` 17 = `du backup` 39.
- **Timestamps**: `todo.txt` 09:00 pe bani, append 09:05 pe, toh `created` aur `modified` alag. `docs` directory ka `modified` bhi 09:05, kyunki 09:05 pe `empty.md` usme add hui (directory ka modified time = uske children ki list kab badli, Unix jaisa).
- **Paths**: `src/./app/../app` → `/home/u1/src/app`. `/home/u1/src/app` se chhe baar `..` → root pe ruk gaya. `/home//u1/` → `/home/u1`.
- **find**: `*.md` ne `empty.md` aur `README.md` pakde, pre-order sorted. `M??n.*` sirf `Main.java`.
- **Deep copy**: `backup/app/Main.java` badla, par `src/app/Main.java` abhi bhi "class Main {}".
- **mv**: `mv docs/todo.txt src` → `src` existing directory hai, toh `src/todo.txt`. `mv src/todo.txt docs/tasks.txt` → target exist nahi karta, toh move + rename ek saath.
- **Edge cases**: har line ek alag exception type. `mkdir /a/b/c` ka error parent (`/a/b`) pe hai, kyunki wahi missing hai. `mv /home/u1 /home/u1/src/app` ka asli target `/home/u1/src/app/u1` hai, jo `/home/u1` ke andar hai. `rm -r /home` reject kyunki is session ka cwd `/home/u1` uske andar hai.
- **Concurrency**: 8 threads × 250 = 2000 files, `/load` mein 10 directories + `log.txt`. Size 2000 × 11 ("0123456789\n") = 22000, plus log 2000 × 2 ("x\n") = 4000, total 26000. Ek bhi append ya file khoti toh numbers kam aate. `mv` race mein exactly ek thread jeeta, baaki saat ko `NoSuchFileException`. Kaunsa thread jeeta ye har run alag hai, isliye sirf counts print kiye.

## Walkthrough

### Path resolution: `cd src/./app/../app` (cwd `/home/u1`)

| Segment | Action | Stack |
|---|---|---|
| (start) | relative, cwd se shuru | `[home, u1]` |
| `src` | push | `[home, u1, src]` |
| `.` | skip | `[home, u1, src]` |
| `app` | push | `[home, u1, src, app]` |
| `..` | pop | `[home, u1, src]` |
| `app` | push | `[home, u1, src, app]` |

Phir `cd` read lock ke andar `dir(path)` se check karta hai ki ye sach mein ek directory hai, aur tabhi `cwd` badalta hai. Galat path pe cwd wahi rehta hai.

Ye **lexical** normalisation hai: `..` ko tree dekhe bina path pe hi resolve kar diya. Bina symlinks ke ye physical resolution jaisa hi hai. Symlinks aate hi farak padta hai (Extension 1).

### `mkdir -p /load/d3` (path walking)

`lookupOrNull` aur `mkdir -p` dono root se ek-ek segment chalte hain:

1. `cur = root`, segment `load`: child nahi hai → nayi `Directory`, root mein add (root ka `modifiedAt` update).
2. `cur = load`, segment `d3`: same.
3. Raaste mein koi segment **file** nikla (`mkdir -p docs/done.txt/x`) → `NotADirectoryException` us segment ke path ke saath.

Existing directory pe `-p` chup rehta hai: isliye 8 threads ek hi `mkdir -p /load/d3` chala ke bhi kabhi `AlreadyExistsException` nahi dekhte.

### `mv` ke checks

```mermaid
flowchart TD
    A["mv src dst"] --> B{"src is root?"}
    B -- yes --> X1["IllegalOperation"]
    B -- no --> C{"dst is an existing dir?"}
    C -- yes --> D["target = dst/srcName"]
    C -- no --> E["target = dst"]
    D --> F{"target == src, or inside src?"}
    E --> F
    F -- yes --> X2["IllegalOperation"]
    F -- no --> G{"target parent is a dir and target is free?"}
    G -- no --> X3["NotADirectory / AlreadyExists"]
    G -- yes --> H["detach, rename, attach"]
```

`mv /home/u1 /home/u1/src/app`: `src/app` existing directory hai, toh target `/home/u1/src/app/u1`. Ye `/home/u1` se shuru hota hai → reject. Agar ye check na hota: `u1` ko root ke `home` se hata ke `app` mein daala jaata, par `app` khud `u1` ke andar hai. Ab `u1` → `src` → `app` → `u1` ek cycle hai jo root se juda hi nahi: poora subtree gayab, aur `du` jaisa recursive call us cycle mein hamesha ghoomta rehta (`StackOverflowError`).

Move ka asli kaam teen lines hai: purane parent se `remove`, `node.name = target.name()`, naye parent mein `add`. Node object wahi rehta hai, toh uska poora subtree aur `createdAt`/`modifiedAt` saath aate hain. Dono parents ka `modifiedAt` badalta hai.

### `cp -r`: deep copy

`Directory.copy` naya `Directory` banata hai aur har child pe `copy` bulata hai; `FileNode.copy` content copy karta hai. `String` immutable hai, toh content share karna safe hai: copy pe `write` naya `String` lagata hai, original ka nahi chhoota. Agar `FileNode` mein `StringBuilder` hota aur copy usi object ko share karti, toh copy pe `append` original mein bhi dikhta. Ye shallow-copy wala bug demo ke "cat src/app/Main.java" line se pakda jaata.

`cp -r /home /home/u1/src` bhi reject hota hai. Humara copy pehle poora bana leta hai aur phir jodta hai, toh infinite loop nahi hota, par result ajeeb hota (home ki copy home ke andar), aur Unix bhi ise mana karta hai.

### `rm` aur working directory

`Shell.rm` pehle check karta hai: `cwd.startsWith(target)`? Haan toh reject. Ye check `Shell` mein hai kyunki cwd session ka hai; `FileSystem` ko pata hi nahi ki kaun kahan khada hai. `FileSystem.rm` khud root aur non-empty directory check karta hai. Directory delete ho gayi toh uska poora subtree garbage collector le jaata hai: koi recursive delete loop nahi chahiye.

### `find` aur glob

`walk` pre-order chalta hai (pehle node, phir children `TreeMap` order mein) aur har node ke **naam** pe `Glob.matches` lagata hai. Matcher do-pointer greedy hai, wahi jo "Wildcard Matching" ([dsa-21](#/topic/dsa-21)) ka linear solution hai:

| name | glob | Kya hua |
|---|---|---|
| `Main.java` | `M??n.*` | `M`=`M`, `?`=`a`, `?`=`i`, `n`=`n`, `.`=`.`, `*` ne `java` khaaya → match |
| `README.md` | `*.md` | `*` pehle kuch nahi khaata; `R` ≠ `.` → backtrack, `*` ek aur char khaata ... jab tak `.md` match na ho |
| `todo.txt` | `*.md` | Koi bhi split `.md` pe khatam nahi hota → no match |

`*` ki last position (`star`) aur us waqt ki name position (`mark`) yaad rakhte hain; mismatch pe `*` ko ek char aur khila ke wahan se retry. Worst case O(n·m), aam naamon pe linear.

### Har class kyun hai

- `FsPath`: ek jagah parsing; baaki code kabhi `split("/")` nahi karta.
- `Node`/`FileNode`/`Directory`: Composite, recursion (`size`, `copy`) type ke andar.
- `FileSystem`: saare rules + ek lock. Tree ka koi reference bahar nahi jaata.
- `Shell`: per-session state (cwd) aur parsing, taaki `FileSystem` UI se azaad rahe.
- `Glob`: pure function, alag se test ho sakta hai.
- Exceptions: caller type pe decide kare, message pe nahi.

## Concurrency

### Kya bigad sakta hai (bina lock ke)

1. **`mkdir -p` ka check-then-act**: do threads ne dekha `/load` nahi hai, dono ne nayi `Directory` banayi, dono ne `children.put` kiya. Doosre `put` ne pehli directory **replace** kar di, aur pehle thread ne usme jo files likhi thi wo gayab.
2. **Lost append**: `content = content + text` read-modify-write hai. Do threads ne same purana content padha, dono ne apna text joda, ek ka text gaya. Demo ka `log.txt` size (4000) isi ko pakadta hai.
3. **Double move**: do threads ne dekha `/race/item` hai, dono ne move kiya. Ek node do jagah, ya ek ka `remove` doosre ke `add` ke beech mein.
4. **Torn reads**: `du` ne aadha tree gin liya, tabhi `mv` ne ek subtree ginti wale hisse se na-gine hisse mein daal diya: wo subtree do baar gina gaya. `find` ka iterator chal raha tha aur `TreeMap` badal gaya: `ConcurrentModificationException`.

### Humara fix: ek `ReentrantReadWriteLock`

| Concern | Mechanism |
|---|---|
| Write ke saare checks + badlaav atomic | Har write method poora `writeLocked` ke andar |
| Readers ko consistent snapshot | Har read method `readLocked` ke andar; bahar sirf copies (`List<String>`, `String`, `long`) |
| Reads ek saath | Read lock shared hai: kai `ls`/`cat`/`find` parallel |
| Node fields pe visibility | Lock ka release/acquire happens-before deta hai; isliye nodes ke fields plain hain, `volatile` nahi |
| cwd | `Shell` per thread, share hi nahi hota |
| Demo clock | `volatile` field + `synchronized advance` |

Demo isko prove karta hai: 2000 files, sahi total size, sahi log size, aur `mv` race mein exactly ek winner.

Lock ke saath ek rule: **public method ek baar lock leta hai, private helpers (`lookup`, `dir`, `place`) maan ke chalte hain ki lock pehle se liya hua hai** aur khud kabhi lock nahi lete. Isse nesting ka sawaal hi nahi uthta.

::: warn
`ReentrantReadWriteLock` mein read lock se write lock pe **upgrade nahi** hota. Agar koi method read lock lekar `if (missing) writeLock().lock()` kare, toh wo khud ka intezaar karta rahega (write lock ke liye saare readers nikalne chahiye, aur ek reader wo khud hai): deadlock. Isliye `mkdir -p`, `write` jaise "dekho phir badlo" operations shuru se write lock lete hain. Downgrade (write rakhte hue read lena, phir write chhodna) allowed hai.
:::

### Per-node locks kyun nahi?

Pehli nazar mein per-directory lock zyada parallel lagta hai: `/a` mein likhne wala `/b` mein likhne wale ko kyun roke? Par `mv` jaise multi-node operations pe ye bikhar jaata hai:

1. **Deadlock**: `mv /x/a /y` ko source parent `/x` aur target parent `/y` dono lock karne hain. Saath mein `mv /y/b /x` pehle `/y` lega phir `/x`. Thread 1 ke paas `/x`, wo `/y` maang raha hai; thread 2 ke paas `/y`, wo `/x` maang raha hai. Circular wait ([mt-11](#/topic/mt-11)).
2. **Lock ordering bhi kaafi nahi**: paths sort karke lock lo toh deadlock nahi hoga. Par subtree check ka kya? `mv /m/p /n/q/r` aur `mv /n/q /m/p/s` ke lock sets alag hain (`/m`, `/n/q/r` vs `/n`, `/m/p/s`), toh dono ek saath chal sakte hain. Dono ne apna subtree check pass kiya, kyunki har ek ne doosre ka move hone se pehle ka tree dekha. Result: `p` `q` ke andar, `q` `p` ke andar: cycle, aur dono subtrees root se gayab.
3. **Path lookup ke dauraan rename**: `/a/b/c` tak pahunchne ke liye `a`, `b` se guzarna hai. Beech mein kisi ne `a` rename kar diya toh tum ab galat (ya purane) path pe ho. Iske liye hand-over-hand locking (lock coupling) chahiye: har step pe child lock lo phir parent chhodo.

Ek global lock ye teeno problems ek saath khatam kar deta hai, aur in-memory tree pe har operation microseconds ka hai, toh contention ka asli nuksaan kam hai. Interview mein bolo: "Pehle sahi, phir measure, phir granular." Asli OS bhi isse bachne ke liye aisa hi karte hain: Linux per-inode locks rakhta hai, par cross-directory rename ke liye poore file system ka ek rename mutex leta hai, exactly is cycle wale race ki wajah se.

### `ConcurrentHashMap` children kaafi kyun nahi?

`ConcurrentHashMap.putIfAbsent` (ya `computeIfAbsent`) se problem 1 (mkdir race) ek directory ke liye theek ho jaata hai. Par `mv` do maps badalta hai (source parent se hatao, target parent mein daalo) aur subtree check poore path pe nirbhar hai. Do atomic operations milkar ek atomic operation nahi bante. Saath hi `du`/`find` ko consistent snapshot nahi milta. Invariant ("tree ek tree hai, har node ek jagah") poore tree ka hai, toh lock bhi poore tree ka.

### Read-write lock ke trade-offs

- **Lambe reads writers ko rokte hain**: bahut bade tree pe `find /` ya `du /` jab tak chalega, koi write nahi. Agar ye problem bane toh copy-on-write (neeche) ya cached sizes.
- **Writer starvation**: lagataar readers aate rahein toh writer ruk sakta hai. Java ka non-fair mode isse kaafi had tak bachata hai (queue ke aage writer ho toh naye readers ruk jaate hain); strict FIFO chahiye toh `new ReentrantReadWriteLock(true)`, thoda kam throughput.
- **Sirf writes hon toh** RW lock ek simple `ReentrantLock` se thoda mehenga hai. Hamara workload read-heavy (`ls`, `cat`, `find`) maana hai.

### Alternatives

| Approach | Pros | Cons |
|---|---|---|
| Ek RW lock (humara) | Simple, `mv` ke saare checks atomic, reads parallel | Saare writes ek line mein; lamba read writers ko rokta hai |
| Per-directory locks + sorted lock order | Alag directories mein writes parallel | Cross-directory `mv` ke liye phir bhi ek global rename lock chahiye; lookup ke liye lock coupling; code mushkil |
| Copy-on-write immutable tree + `AtomicReference<Directory> root` | Reads lock-free aur snapshot-consistent; `du`/`find` kabhi writers ko nahi rokte | Har write root se us node tak ka path copy karta hai (O(depth)); writes ko phir bhi CAS retry ya ek writer lock chahiye |
| Single writer thread (queue of commands) | Koi lock nahi, order clear | Async API; reads ko bhi queue se ya snapshot se guzarna padega |
| `StampedLock` optimistic reads | Chhote reads (`stat`) bina lock ke, validate karke | Validate fail hone pe retry; recursive reads (`du`) pe kaam ka nahi ([mt-04](#/topic/mt-04)) |

::: interview
"Ye file system 10 machines pe chalana hai toh?" Tree ek jagah ka metadata hai (namespace), content alag blob store mein. Namespace ek strongly consistent store mein (ek leader, ya Raft group, [hld-15](#/topic/hld-15)), files ke blocks object storage mein, aur clients pe metadata cache. Ye Dropbox/Drive wala design hai ([hld-d15](#/topic/hld-d15)). `mv` metadata ka ek transaction ban jaata hai, isliye wahan bhi "namespace pe ek serialised writer" wala idea zinda rehta hai.
:::

## Extensions the interviewer will ask for

### 1. "Symlinks add karo"

Nayi leaf `Symlink extends Node` jo ek target path (string) rakhti hai, `permits` mein uska naam. Lookup mein jab segment symlink nikle, toh uske target ko (relative ho toh symlink ki directory se) resolve karke baaki segments wahan se aage chalao. Do cheezein zaroori: **hop limit** (Linux 40 pe `ELOOP` deta hai) taaki `a → b → a` cycle mein na ghoome, aur `..` ka matlab tay karna. Lexical `..` (path pe) aur physical `..` (link follow karke asli parent) alag jawab de sakte hain; shell ka `cd` lexical karta hai, OS physical. `du`/`find` default mein links follow nahi karte (warna cycles), `rm` link hatata hai target nahi.

```java nocheck
static final class Symlink extends Node {
    final String target;                        // stored as written, resolved at lookup time
    Symlink(String name, String target, Instant now) { super(name, now); this.target = target; }
    @Override long size() { return target.length(); }          // like Unix: the length of the target string
    @Override Node copy(String newName, Instant now) { return new Symlink(newName, target, now); }
    @Override String type() { return "link"; }
}
// in lookup: if (cur instanceof Symlink s) { if (++hops > 40) throw new FsException("too many links");
//            cur = lookup(FsPath.parse(s.target, pathOfLinkParent)); }
```

### 2. "Owner aur permissions"

`Node` mein `owner` aur `int mode` (jaise `0644`). `Shell` ke paas ek `user`. `FileSystem` ke methods `user` lete hain aur check karte hain: directory traverse karne ke liye `x`, `ls` ke liye directory pe `r`, `cat` ke liye file pe `r`, `write` ke liye file pe `w`, aur create/delete/rename ke liye **parent directory** pe `w` (file pe nahi: delete karna directory ki list badalna hai). Naya error type `PermissionDeniedException`. Check ek `PermissionPolicy` interface ke peeche rakho taaki "root sab kar sakta hai" ya ACLs baad mein plug ho sakein.

```java nocheck
interface PermissionPolicy { void check(String user, Node node, char perm, FsPath path); }   // throws PermissionDenied
// lookup(): for every directory passed through -> policy.check(user, dir, 'x', at)
// place()/rm(): policy.check(user, parentDir, 'w', parentPath)
```

### 3. "`grep` tez karo, lakhon files hain"

Abhi `grep` har file ka content padhta hai: O(total bytes). Inverted index rakho: word → set of paths ([hld-25](#/topic/hld-25)). `write`/`append`/`rm`/`mv` ke andar (usi write lock mein) index update. `mv` pe paths badalte hain, isliye index mein path ki jagah stable **node id** rakho aur path query ke waqt banao. Trade-off: har write mehenga, index ki memory, aur substring search ke liye word index kaafi nahi (n-gram index chahiye).

### 4. "History aur undo chahiye"

Command pattern ([lld-10](#/topic/lld-10)): har command ek object (`MkdirCommand`, `MoveCommand`) jiske paas `execute()` aur `undo()`. `mv` ka undo ulta `mv` hai, `write` ka undo purana content wapas. `rm` ka undo mushkil hai: delete karne ke bajaye node ko ek trash map mein rakho (node object hi poora subtree hai, toh restore ek `add`). `Shell.exec` ka `switch` ek `Map<String, CommandFactory>` ban jaata hai, aur naya command = nayi class.

### 5. "`du /` O(1) chahiye"

Har `Directory` mein cached `long totalBytes`. Kisi file ka size `delta` se badle toh root se us file tak ke har directory mein `+delta`. Humare paas path hai hi, toh `write` ke andar `lookup` jin directories se guzra, unhe update karo (ya parent pointers rakho). `mv` pe source ke ancestors se `−size`, target ke ancestors mein `+size`; `cp` pe sirf target side. Sab usi write lock mein, toh cached values hamesha tree se match karti hain. Writes O(depth), `du` O(1). Per-user quota bhi isi se: create/write se pehle `used + delta <= quota` check.

### 6. "Restart pe data na jaaye"

Write-ahead log: har write command (normalised absolute paths ke saath) pehle ek append-only file mein, phir tree pe. Restart pe log replay. Log lamba ho jaaye toh periodic snapshot (tree serialise) + snapshot ke baad ka log. Ye wahi idea hai jo databases aur LSM trees use karte hain ([hld-09](#/topic/hld-09)); event sourcing ka chhota roop ([hld-19](#/topic/hld-19)). Log mein `now` bhi likho, taaki replay pe timestamps same aayein (clock replay pe use nahi hona chahiye).

## Common mistakes

- **Har method mein apna `split("/")`**: kahin `..` handle hua, kahin nahi. Ek `FsPath.parse`, baaki sab absolute paths pe.
- **String prefix se subtree check**: `"/ab".startsWith("/a")` true hai, par `/ab` `/a` ke andar nahi. Segments ki list pe prefix check karo.
- **`mv` mein subtree check bhoolna**: `mv /a /a/b` se cycle, poora subtree gayab, aur agla `du` `StackOverflowError`.
- **Shallow `cp -r`**: children ka same object naye parent mein daal diya. Ab ek node do parents mein hai, copy badli toh original bhi badla, aur `rm` ek jagah se karne pe doosri jagah bhi gayab.
- **`cwd` ko `FileSystem` ka field banana**: ek user ka `cd` sabke relative paths badal deta hai.
- **Node mein full path store karna**: directory `mv` pe poore subtree ke paths rewrite.
- **`rm -r /` ya apna cwd delete hone dena**: interviewer inhi se test karta hai.
- **`isDirectory` flag wali ek class**: har method mein `if`, aur file pe `children` ka bug.
- **`HashMap` children aur unsorted `ls`**: output har run alag, demo flaky.
- **Per-node locks se shuru karna**: `mv` pe deadlock aur cycle races. Pehle ek RW lock, phir measure.
- **Read lock se write lock pe upgrade ki koshish**: `ReentrantReadWriteLock` mein ye khud se deadlock hai.
- **Domain code mein `Instant.now()`**: timestamps test mein check hi nahi ho sakte. `Clock` inject karo.

## Quick recap

- Composite: `Node` (abstract, sealed) → `FileNode` (leaf), `Directory` (`TreeMap` children). `size()` aur `copy()` recursion se.
- `FsPath` value object: stack se normalise (`.` skip, `..` pop, root pe `..` no-op, `//` skip); andar sirf absolute paths; prefix check segments pe.
- `Shell` = session (cwd, parsing), `FileSystem` = shared tree + rules + lock.
- `mv`/`cp`/`rename` ek `place` method: root, `-r`, target resolution, same path, **own subtree**, target free; phir detach/rename/attach ya deep copy.
- `rm`: root kabhi nahi, non-empty ke liye `-r`, session ka cwd ya uska ancestor nahi.
- Specific exceptions: NoSuchFile, NotADirectory, IsADirectory, AlreadyExists, DirectoryNotEmpty, InvalidPath, IllegalOperation.
- Ek `ReentrantReadWriteLock`: reads parallel, writes exclusive, checks + change atomic. Per-node locks pe `mv` deadlock aur cycle race.
- Time injected `Clock` se; har write `now` ek baar padhta hai.

::: card
@q In-memory file system mein kaunsa design pattern aur kyun?
@a Composite. `Node` abstract base (naam, timestamps, `size()`, `copy()`), `FileNode` leaf, `Directory` composite jiske children `Node` hain. `du` aur `cp -r` dono pe ek hi call: directory apne children pe wahi method bulati hai. File ke paas children hain hi nahi, toh "file mein child daal diya" wala bug type system rokta hai.
:::

::: card
@q Directory ke children kis collection mein rakhoge?
@a `TreeMap<String, Node>`. `ls` ko sorted output chahiye, jo `TreeMap` free mein deta hai (O(k)); lookup O(log k). `HashMap` se lookup O(1) par har `ls` pe sort O(k log k) aur iteration order random. Directories chhoti hoti hain, toh `TreeMap` ka simple code aur deterministic output jeet-ta hai.
:::

::: card
@q Path normalisation kaise karte ho?
@a Absolute ho toh khaali stack, warna cwd ke segments se shuru. `/` pe split; khaali segment aur `.` skip, `..` pe pop (stack khaali ho toh kuch nahi, isliye root ke upar `..` root hi), baaki push. Result ek `FsPath` value object; iske baad poora code sirf absolute normalised paths dekhta hai. Ye LeetCode "Simplify Path" wali stack trick hai.
:::

::: card
@q `mv /a /a/b` kyun reject karna zaroori hai, aur check kaise karte ho?
@a `a` ko `a/b` ke andar daala toh `a → b → a` cycle banti hai jo root se judi nahi: poora subtree gayab, aur recursive `du` kabhi khatam nahi hota. Check: final target path (`/a/b/a`) source path (`/a`) se **segments ke level pe** shuru hota hai? Toh reject. O(depth), tree search nahi. String `startsWith` galat hai (`/ab` vs `/a`).
:::

::: card
@q `cp -r` mein deep copy kyun aur kaise?
@a Shallow copy mein same child objects do parents mein hote: copy badlo toh original badle, ek jagah `rm` toh doosri jagah bhi asar. `Directory.copy` naya directory banake har child ka `copy` bulata hai; `FileNode.copy` content copy karta hai (`String` immutable hai, toh share safe). Copy ke timestamps naye.
:::

::: card
@q Working directory (cwd) kahan rakhoge?
@a Session (`Shell`) mein, `FileSystem` mein nahi. Do users ek tree pe alag directories mein ho sakte hain; cwd shared field hota toh ek ka `cd` doosre ke relative paths badal deta. `Shell` per user/thread hai, thread-safe hone ki zaroorat nahi; `FileSystem` shared aur thread-safe, sirf absolute paths samajhta hai.
:::

::: card
@q Node mein full path kyun store nahi karte?
@a Directory `mv` hone pe uske neeche ke har node ka path rewrite karna padta: O(subtree size) aur bug-prone. Node sirf apna naam jaanta hai; path root se traversal se banta hai. `mv` bas parent se hatao, naam badlo, naye parent mein jodo: O(log k).
:::

::: card
@q Concurrency ke liye ek global ReadWriteLock kyun, per-node locks kyun nahi?
@a `mv` do directories badalta hai. Per-node locks mein `mv /x/a /y` aur `mv /y/b /x` ulte order mein lock lekar deadlock karte hain. Sorted order se deadlock bachta hai, par `mv /m/p /n/q/r` aur `mv /n/q /m/p/s` ke lock sets alag hain, dono subtree check pass karte hain aur cycle ban jaati hai. Ek RW lock: reads parallel, writes atomic, aur saare checks ek consistent tree pe.
:::

::: card
@q `ReentrantReadWriteLock` ke saath kaunsi galti deadlock karti hai?
@a Read lock rakhte hue write lock lena (upgrade). Write lock ke liye saare readers nikalne chahiye, aur ek reader khud ye thread hai, toh wo hamesha intezaar karega. Isliye "dekho phir badlo" operations (`mkdir -p`, `write`) shuru se write lock lete hain. Ulta (write → read downgrade) allowed hai.
:::

::: card
@q `mkdir -p` bina lock ke kaise toot sakta hai?
@a Check-then-act: do threads dekhte hain `/load` nahi hai, dono naya `Directory` banate hain, dono `children.put` karte hain. Doosra `put` pehli directory replace kar deta hai, aur pehle thread ki likhi files gayab. Write lock mein poora walk + create atomic hai, aur existing directory pe `-p` chup rehta hai.
:::

::: card
@q `du /` bade tree pe tez kaise karoge?
@a Har `Directory` mein cached `totalBytes`. File ka size `delta` se badle toh root se us file tak ki har directory mein `+delta` (path hamare paas hai, ya parent pointers). `mv` pe source ancestors se minus, target ancestors mein plus. Sab usi write lock mein. Writes O(depth), `du` O(1). Isi se per-user quota bhi check hota hai.
:::

::: quiz
@q cwd `/home/u1/src` hai. `cd ../../../../x/./../y` ke baad (maan lo `/y` exist karti hai) `pwd` kya dikhayega?
@options
- `/home/y`
- `/y`
- `NoSuchFileException`, kyunki root ke upar nahi ja sakte
- `/home/u1/y`
@answer 2
@explain Stack `[home, u1, src]`. Chaar `..`: teen pop, chautha root pe no-op → `[]`. `x` push, `.` skip, `..` pop → `[]`, `y` push → `[y]`. Root ke upar `..` error nahi, root hi rehta hai. Normalisation lexical hai, toh beech wala `x` exist kare ya na kare, farak nahi padta.
:::

::: quiz
@q `mv /docs /docs/archive` (dono directories exist karti hain). Kya hona chahiye?
@options
- `docs` `archive` ke andar chala jaaye
- Reject: target `/docs/archive/docs` source `/docs` ke subtree mein hai
- `AlreadyExistsException`
- `archive` bahar aa jaaye aur `docs` uske andar
@answer 2
@explain `archive` existing directory hai, toh target `/docs/archive/docs`. Ye `/docs` ke segments se shuru hota hai, yaani apne hi subtree mein move: cycle banegi aur subtree root se kat jaayega. Isliye `IllegalOperationException`.
:::

::: quiz
@q Subtree check string se kiya: `target.toString().startsWith(src.toString())`. `/a` aur `/ab` dono directories hain. `mv /a /ab` pe kya hoga?
@options
- Sahi move: `/a` ban jaata hai `/ab/a`
- Galat reject: target `"/ab/a"` string `"/a"` se shuru hota hai, jabki `/ab` `/a` ke andar hai hi nahi
- Cycle ban jaati hai
- `AlreadyExistsException`
@answer 2
@explain String prefix ko `/ab` aur `/a/...` mein farak nahi dikhta, toh valid move reject ho jaata hai. Segments ki list pe prefix check karo (`parts.subList(0, n).equals(other.parts)`): `[ab, a]` ka pehla segment `ab` hai, `a` nahi.
:::

::: quiz
@q Per-directory locks, sorted lock order ke saath. Thread 1: `mv /m/p /n/q/r`, Thread 2: `mv /n/q /m/p/s`, ek saath. Kya ho sakta hai?
@options
- Deadlock
- Kuch nahi, sorted order sab bacha leta hai
- Dono subtree check pass karke chal jaate hain aur `p`, `q` ek doosre ke andar cycle bana lete hain, root se kat ke
- Ek ko `AlreadyExistsException`
@answer 3
@explain Lock sets alag hain (`/m`, `/n/q/r` vs `/n`, `/m/p/s`), toh dono parallel chalte hain aur har ek ne doosre ke move se pehle ka tree check kiya. Sorted order deadlock rokta hai, ye race nahi. Isliye cross-directory rename ko ek global lock chahiye (Linux bhi aisa karta hai).
:::

::: quiz
@q Ek method `readLock().lock()` ke baad `if (missing) { writeLock().lock(); ... }` karta hai (`ReentrantReadWriteLock`). Kya hoga?
@options
- Lock upgrade ho jaayega
- Thread hamesha ke liye ruk jaayega: write lock ke liye saare read locks chhootne chahiye, aur ek uska apna hai
- `IllegalMonitorStateException`
- Dono locks mil jaayenge kyunki lock reentrant hai
@answer 2
@explain Reentrant ka matlab same type ka lock dobara lena hai. Read se write upgrade supported nahi; thread apne hi read lock ka intezaar karta hai. Write lock shuru se lo.
:::

::: quiz
@q `/home/u1` mein `a.txt` (10 bytes), `docs/b.txt` (5 bytes) aur khaali directory `tmp` hai. `cp -r docs docs2` ke baad `du /home/u1`?
@options
- 15
- 20
- 25
- 10, kyunki `du` sirf seedhe children ki files ginta hai
@answer 2
@explain `du` poora subtree jodta hai. Deep copy ke baad `docs2/b.txt` ek alag 5-byte file hai: 10 + 5 + 5 = 20. Khaali directory `tmp` ka size 0.
:::

::: quiz
@q Working directory ko `Shell` (session) mein kyun rakha, `FileSystem` mein kyun nahi?
@options
- `FileSystem` mein rakhne se memory zyada lagti
- Har user ka apna cwd hota hai; shared field mein ek user ka `cd` doosre ke relative paths badal deta
- `FileSystem` ko relative paths samajhne hi nahi chahiye kyunki wo thread-safe nahi hai
- Kyunki `cd` read operation hai
@answer 2
@explain cwd session ki state hai, tree ki nahi. `Shell` per user/thread hai aur relative paths ko absolute mein badal ke `FileSystem` ko deta hai; `FileSystem` shared aur thread-safe rehta hai.
:::
