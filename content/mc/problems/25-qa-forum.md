# Machine coding: Stack Overflow-style Q&A

Interviewer ise aksar "Stack Overflow design karo" bol ke deta hai. Hum ise ek generic **Q&A forum** ki tarah banayenge: users sawaal poochte hain, jawab dete hain, comment karte hain, vote karte hain, asker ek jawab accept karta hai, aur reputation se privileges khulte hain. Sunne mein CRUD lagta hai, par isme chaar jagah log fisalte hain:

1. **Vote change ka maths**: ek user ne pehle downvote kiya, phir upvote. Score +2 hona chahiye, aur author ki reputation pe pehle wala −1 *wapas* plus naya +8. Log naya effect jod dete hain par purana ulta karna bhool jaate hain, ya "upvote again = retract" handle hi nahi karte.
2. **Reputation ka floor**: "reputation 1 se neeche nahi jaati". Har event pe `max(1, rep + delta)` lagaya toh vote retract karne pe reputation *badh* sakti hai jo kabhi ghati hi nahi thi, aur concurrent votes ka final answer order pe depend karne lagta hai.
3. **Accept switch**: asker ne pehle A2 accept kiya, phir A1. A2 ke author ka +12 hatna chahiye, A1 ke author ko milna chahiye, aur asker ko +1 do baar nahi.
4. **Concurrency**: 200 log ek hi answer pe ek saath vote kar rahe hain. Score, stored votes aur author ki reputation teeno hamesha ek doosre se match karein.

Upar se search: tag se, kai tags ke AND se, aur title ke keyword se, sorted by score phir newest. Ye ek chhota **inverted index** hai ([hld-25](#/topic/hld-25)). Ye chapter [lld-04](#/topic/lld-04) wala 90-minute process follow karta hai; `Clock`, custom exceptions aur in-memory repositories ka toolkit [mc-02](#/topic/mc-02) mein hai.

## Problem statement

> Ek Q&A forum ka backend banao (in-memory). Users questions post karte hain (title, body, tags), doosre answers dete hain, questions aur answers pe comment aur up/down vote hota hai. Asker ek answer accept kar sakta hai. Votes aur accepts se reputation banti hai, aur kuch actions ke liye minimum reputation chahiye. Questions tag aur keyword se search ho sakein.

### Must-haves

1. **Users**: unique handle, reputation 1 se shuru.
2. **Ask**: title, body, **1–5 tags**. Tags normalise hon: trim, lowercase, beech ke spaces `-` (`" Linked List "` → `linked-list`), duplicates hatein.
3. **Answer** ek question pe; **comment** question ya answer pe.
4. **Vote** up/down, questions aur answers dono pe:
   - ek user ka ek post pe ek hi vote;
   - vote badla toh purana effect ulta, naya lagu; same vote dobara = retract;
   - apne post pe vote nahi.
5. **Accept**: sirf asker, ek hi accepted answer, switch kar sakta hai.
6. **Reputation** config rules se (ye humari table hai, kisi real product ki nahi):

   | Event | Effect |
   |---|---|
   | Question pe upvote | author +3 |
   | Answer pe upvote | author +8 |
   | Downvote (kisi bhi post pe) | author −1 |
   | Answer accept hua | answer author +12, accepter +1 (apna hi answer accept kiya toh kuch nahi) |
   | Floor | dikhne wali reputation kabhi 1 se neeche nahi |

7. **Privileges** reputation se: upvote ≥ 1, comment ≥ 5 (apne thread pe hamesha allowed), downvote ≥ 10.
8. **Search**: tag se, tags ke AND se, title keyword se (aur dono ka AND). Order: **score desc, phir newest**.
9. **Answers list**: accepted answer sabse upar, phir score desc (tie pe purana pehle).
10. **Concurrency**: kai users ek post pe ek saath vote karein, score aur reputation consistent rahein.

### Good-to-haves

- Bounty: asker apni reputation daav pe lagaye, best answer ko mile.
- Duplicate ke roop mein close karna.
- Edit history (revisions).
- Badges (Observer se), jaise "answer score 10 pahuncha".

### Interface

```text
register(handle)                                  -> User
ask(userId, title, body, tags)                    -> Question
answer(userId, questionId, body)                  -> Answer
comment(userId, postId, text)                     -> Comment
vote(userId, postId, UP | DOWN)                   -> resulting vote (UP / DOWN / NONE)
accept(userId, answerId)                          -> true if it changed
search(tags, keywords)                            -> List<QuestionSummary>
answers(questionId)                               -> List<AnswerView>
reputation(userId)                                -> int
```

## Clarifying questions

| Sawaal | Humara assumption |
|---|---|
| Ids kaise? | `AtomicLong` se: questions `Q1, Q2…`, answers `A1…`, comments `C1…`. Post id se pata chal jaata hai type kya hai. |
| Time kahan se? | Injected `Clock` ([mc-02](#/topic/mc-02)). Demo mein settable `MutableClock`, UTC `Instant`. "Newest" isi se. |
| Vote button do baar dabaya toh? | Toggle: same vote dobara = retract. UP ke baad DOWN = switch (purana ulta, naya lagu). |
| Comments pe vote? | Nahi. Comments ka score aur reputation nahi (extension). |
| Downvote karne wale ki reputation kategi? | Nahi, sirf author ki −1. Policy mein ek field jod ke ho sakta hai. |
| Reputation floor kaise apply ho? | Har user ke **saare events ka raw sum** rakhte hain, aur floor sirf **padhte waqt**: `shown = max(1, 1 + earned)`. Wajah "Design decisions" mein. |
| Asker apna hi answer accept kare? | Allowed, par koi reputation nahi (warna khud ko +13 dene ka raasta). |
| Accept wapas lena (unaccept)? | Must-have mein switch hai; unaccept extension. Same answer dobara accept = no-op (`false`). |
| Privilege kab check? | Action ke waqt, voter ki current reputation pe. Retract bhi wahi privilege maangta hai (simple rule). |
| Tags ke rules? | Normalise ke baad `[a-z0-9][a-z0-9+#.-]{0,24}`, 1–5 distinct. `c++`, `c#`, `node.js` valid; `c++ / rust` invalid. |
| Keyword search kaisa? | Title ko lowercase words mein todo (`[^a-z0-9]+` pe split), exact word match. Prefix/fuzzy extension. |
| Edit/delete, close, bounty? | Out of scope; Extensions mein. |
| Concurrency? | Haan. Ek post pe parallel votes; alag posts independent. |

::: tip
Round shuru hote hi reputation table ko **data** bol do: "Ye numbers ek `ReputationPolicy` record mein rahenge, code mein `+8` kahin hardcode nahi hoga." Interviewer jab bole "answer upvote ab +15 karo" ya "downvoter ka bhi −1 karo", toh tum ek constructor argument badalte ho, koi if-else nahi.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `User` | Entity | Handle + `AtomicInteger earned` (saare reputation events ka raw sum) |
| `Post` (abstract) | Entity base | Id, author, body, time, **lock**, votes map, score, comments; `applyVote` ka poora logic |
| `Question` | Entity (Post) | Title, tags, answers, accepted answer; `accept` (switch ke saath) |
| `Answer` | Entity (Post) | Kis question ka hai |
| `Vote` | Value object (record) | `(voterId, postId, type, castAt)`; post ke andar voterId se keyed, toh key = (user, post) |
| `Comment` | Value object (record) | Id, post, author, text, time |
| `VoteType` | Enum | `UP(+1)`, `DOWN(−1)`, `NONE(0)`: score maths enum value se |
| `ReputationPolicy` | Config (record) | Points table, starting rep, floor, privilege thresholds |
| `Privilege` | Enum | `UPVOTE`, `COMMENT`, `DOWNVOTE` |
| `QaForum` | Service | Registry, validation, privileges, tag + word inverted index, search, sorting |
| `QuestionSummary`, `AnswerView` | Read models (records) | Snapshot (score ek baar padha) jinhe sort karte hain |
| `QaException` + 4 subclasses | Exceptions | `InvalidInput`, `NotFound`, `NotAllowed`, `InsufficientReputation` |

```mermaid
classDiagram
    class Post {
        <<abstract>>
        +applyVote(voter, type)
        +upvoteReward(policy)
    }
    Post <|-- Question
    Post <|-- Answer
    Question "1" o-- "0..*" Answer
    Post "1" *-- "0..*" Vote
    Post "1" *-- "0..*" Comment
    Post --> User : author
    QaForum "1" *-- "0..*" Post
    QaForum "1" *-- "0..*" User
    QaForum --> ReputationPolicy
    QaForum ..> QuestionSummary : search
    QaForum ..> AnswerView : answers
```

`Post` abstract base hai kyunki voting, score aur comments Question aur Answer dono mein **bilkul same** hain. Farak sirf ek rule ka hai: upvote pe author ko kitne points (`upvoteReward`). Wo ek abstract method hai, baaki sab base mein ek hi jagah.

## Design decisions and patterns

### 1. `Post` abstract base + ek polymorphic hook

`applyVote` ek baar `Post` mein likha hai. `Question.upvoteReward` `policy.questionUpvote()` (3) deta hai, `Answer.upvoteReward` `policy.answerUpvote()` (8). Yahi Template Method ka chhota roop hai ([lld-10](#/topic/lld-10)): algorithm base mein, ek step subclass mein.

Inheritance yahan theek kyun hai (composition over inheritance ke baawajood, [lld-03](#/topic/lld-03))? Question aur Answer sach mein "is-a post" hain, shared state (votes, score, lock) aur shared behaviour (vote rules) dono hain, aur hierarchy do level pe band hai. Comment ko `Post` nahi banaya: uska vote/score nahi hai, toh wo base ka contract tod deta (LSP).

### 2. Vote = (user, post) key, change = "purana ulta, naya lagu"

Har post ke andar `Map<String, Vote> votes` (voterId → vote). Post khud key ka doosra hissa hai, toh effectively key `(user, post)` hai, aur "ek user ka ek vote" map ki nature se pakka.

Vote change ka ek hi formula, saare cases ek saath:

```text
from = purana vote (NONE agar nahi tha)
to   = requested == from ? NONE : requested        // same click = retract
score  += to.value - from.value                    // UP=+1, DOWN=-1, NONE=0
author += rep(to) - rep(from)                      // rep(UP)=3/8, rep(DOWN)=-1, rep(NONE)=0
```

| Pehle | Click | Baad | Score Δ | Answer author Δ |
|---|---|---|---|---|
| NONE | UP | UP | +1 | +8 |
| UP | UP | NONE | −1 | −8 |
| DOWN | UP | UP | +2 | +9 |
| UP | DOWN | DOWN | −2 | −9 |

Koi `if (old == UP && new == DOWN)` ki seedhi nahi. Ye wahi trick hai jo accept switch mein bhi lagti hai: **effect(new) − effect(old)**.

### 3. `ReputationPolicy` as data

Points, starting reputation, floor aur privilege thresholds ek record mein (`ReputationPolicy.defaults()`). Service aur posts sirf policy se poochte hain. Naya rule (downvoter ko −1, bounty) = policy mein field + ek jagah use. Test mein alag policy inject karna aasaan.

### 4. Floor on read, raw sum on write

Do tareeke hain floor lagane ke:

| | Per-event clamp: `rep = max(1, rep + Δ)` | Raw sum, clamp on read: `shown = max(1, 1 + earned)` |
|---|---|---|
| Retract exact ulta karta hai? | Nahi. Rep 1 pe −1 aaya (clamp, 1 hi raha), retract pe +1 → 2. Free ki reputation. | Haan. Sum mein −1 aur +1 cancel. |
| Concurrent votes ka final answer | Order pe depend (clamp commutative nahi) | Order-independent (addition commutative) |
| Neeche gaya user wapas kaise aata hai | Turant | Pehle "karza" bharna padta hai |

Humne doosra chuna aur rule saaf bola: **reputation = 1 + saare events ka sum, dikhate waqt 1 se neeche nahi**. Demo mein frank: do downvotes ke baad dikhta 1 (earned −2), ek retract ke baad bhi 1 (earned −1), do upvotes ke baad 6. Per-event clamp se yahi sequence 1 → 1 → 2 → 5 → 8 deta, yaani 2 points free. Interview mein ye trade-off bolna strong signal hai; product koi bhi rule chune, par **rule likha hua aur deterministic** hona chahiye.

### 5. Inverted index: tag → question ids, word → question ids

`tagIndex: Map<String, Set<String>>` aur `wordIndex` (title words). Search:

1. Har tag/keyword ka posting set nikaalo (`getOrDefault(term, Set.of())`).
2. **Sabse chhote set se shuru** karke `retainAll` (AND). Rare term pehle = kam kaam, aur koi set khaali hua toh turant ruk jao.
3. Har hit ka `QuestionSummary` snapshot (score **ek baar** padha), phir sort: score desc → `createdAt` desc → seq desc.

Snapshot kyun? Score concurrent votes se badal raha ho aur comparator har compare pe live `score()` padhe, toh sort ke beech order badal jaata hai aur `TimSort` "Comparison method violates its general contract" phenk sakta hai. Isi wajah se posting sets ke size bhi pehle `Posting` record mein ek baar padh ke sort karte hain.

`ask` mein **pehle `posts.put`, phir index**: koi search index mein id dekhe toh `posts.get(id)` hamesha mile. Ulta kiya toh null aa sakta hai. Bade scale pe yahi index Lucene/Elasticsearch jaisa engine sambhalta hai ([hld-25](#/topic/hld-25), [hld-d20](#/topic/hld-d20)).

### 6. Accept: question ke lock mein switch

`Question.accept(a)` question ke lock ke andar: `accepted == a` toh no-op; purana tha toh `award(old, −1)`; `award(new, +1)`; `accepted = a`. `award` self-accept pe kuch nahi deta. Asker ka +1 switch pe −1 +1 = 0 net, toh "do baar +1" ka bug structurally nahi ho sakta. Accepted answer ka sach ek hi jagah hai (`Question.accepted`), `Answer` pe koi `isAccepted` flag nahi jo drift kare.

### 7. Exceptions jo batayein kya galat hua

`InvalidInputException` (bad tag, blank title), `NotFoundException` (unknown user/post), `NotAllowedException` (self-vote, non-asker accept), `InsufficientReputationException` (privilege). API layer inhe 400 / 404 / 403 mein map kar sakti hai ([mc-02](#/topic/mc-02)).

### Jo humne jaan-boojh ke nahi kiya

- **Ek global `votes` table `Map<VoteKey, Vote>`** service mein: ho sakta hai, par tab vote aur score alag jagah rehte aur dono ko ek atomic step mein badalne ke liye alag lock chahiye. Post ke andar rakhne se post ka lock dono ko guard karta hai.
- **Reputation ko `int` field + `synchronized` user**: user ki reputation kai posts se ek saath badalti hai; `AtomicInteger.addAndGet` kaafi hai kyunki update ek hi number pe commutative add hai.
- **Score ko votes se har baar count karna**: correct par O(votes) per read. Hum score maintain karte hain aur demo mein `storedVoteSum()` se cross-check karte hain.
- **Badges, bounty, close, edit history** main code mein: good-to-haves, Extensions mein.
- **Singleton forum**: `Main` mein ek instance, clock aur policy inject.

### SOLID notes

- **SRP**: vote maths `Post` mein, accept rules `Question` mein, points table `ReputationPolicy` mein, indexing/search/privileges `QaForum` mein.
- **OCP**: naya post type (jaise "Article") = `Post` ki subclass + `upvoteReward`; naya rule = policy field.
- **LSP**: `Question` aur `Answer` dono `Post` ke vote contract ko poora maante hain; isliye `Comment` ko `Post` nahi banaya.
- **DIP**: `QaForum` ko `Clock` aur `ReputationPolicy` bahar se milte hain.

## Java code

Ek file, seedha run hone wali. Round mein packages: `model/` (Post, Question, Answer, Vote, Comment), `policy/`, `service/`, `search/`.

```java run
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Pattern;

public class Main {

    // ========== errors: one base type, subclasses say what kind of failure it was ==========
    static class QaException extends RuntimeException {
        QaException(String message) { super(message); }
    }
    static class InvalidInputException extends QaException {
        InvalidInputException(String message) { super(message); }
    }
    static class NotFoundException extends QaException {
        NotFoundException(String message) { super(message); }
    }
    static class NotAllowedException extends QaException {
        NotAllowedException(String message) { super(message); }
    }
    static class InsufficientReputationException extends QaException {
        InsufficientReputationException(String message) { super(message); }
    }

    // ========== time: a settable clock so the demo is deterministic ==========
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;
        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }
        synchronized void advance(Duration d) { now = now.plus(d); }
        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
    }

    // ========== config: reputation rules and privilege thresholds are data, not if-else ==========
    enum Privilege { UPVOTE, COMMENT, DOWNVOTE }

    record ReputationPolicy(int questionUpvote, int answerUpvote, int downvoteToAuthor,
                            int acceptToAnswerer, int acceptToAccepter,
                            int startingReputation, int floor, Map<Privilege, Integer> thresholds) {
        ReputationPolicy {
            thresholds = Map.copyOf(thresholds);
        }

        static ReputationPolicy defaults() {
            return new ReputationPolicy(3, 8, -1, 12, 1, 1, 1,
                    Map.of(Privilege.UPVOTE, 1, Privilege.COMMENT, 5, Privilege.DOWNVOTE, 10));
        }

        // Shown reputation = start + every event ever earned, clamped at the floor on READ.
        int shown(int earned) { return Math.max(floor, startingReputation + earned); }

        int threshold(Privilege p) { return thresholds.getOrDefault(p, 0); }
    }

    // ========== users ==========
    static final class User {
        final String id;
        private final AtomicInteger earned = new AtomicInteger();   // sum of all reputation events, may go negative

        User(String id) { this.id = id; }

        void addEarned(int delta) { if (delta != 0) earned.addAndGet(delta); }
        int earned() { return earned.get(); }
    }

    // ========== posts: Question and Answer share votes, score and comments ==========
    enum VoteType {
        UP(1), DOWN(-1), NONE(0);
        final int value;
        VoteType(int value) { this.value = value; }
    }

    record Vote(String voterId, String postId, VoteType type, Instant castAt) {}

    record Comment(String id, String postId, String authorId, String text, Instant createdAt) {}

    abstract static class Post {
        final String id;
        final long seq;
        final User author;
        final String body;
        final Instant createdAt;
        protected final ReentrantLock lock = new ReentrantLock();
        private final Map<String, Vote> votes = new HashMap<>();      // voterId -> vote; key (user, post); guarded by lock
        private volatile int score;                                    // written only under lock
        private final List<Comment> comments = new CopyOnWriteArrayList<>();

        Post(String id, long seq, User author, String body, Instant createdAt) {
            this.id = id; this.seq = seq; this.author = author; this.body = body; this.createdAt = createdAt;
        }

        abstract int upvoteReward(ReputationPolicy p);               // the only rule that differs per post type

        private int reputationFor(VoteType t, ReputationPolicy p) {
            return switch (t) {
                case UP -> upvoteReward(p);
                case DOWN -> p.downvoteToAuthor();
                case NONE -> 0;
            };
        }

        // Vote, score and the author's reputation change together under this post's lock.
        // Clicking the same vote again retracts it; switching undoes the old effect and applies the new one.
        VoteType applyVote(String voterId, VoteType requested, Instant now, ReputationPolicy p) {
            lock.lock();
            try {
                Vote old = votes.get(voterId);
                VoteType from = old == null ? VoteType.NONE : old.type();
                VoteType to = requested == from ? VoteType.NONE : requested;
                if (to == VoteType.NONE) votes.remove(voterId);
                else votes.put(voterId, new Vote(voterId, id, to, now));
                score += to.value - from.value;
                author.addEarned(reputationFor(to, p) - reputationFor(from, p));
                return to;
            } finally {
                lock.unlock();
            }
        }

        int score() { return score; }

        int storedVoteSum() {
            lock.lock();
            try {
                return votes.values().stream().mapToInt(v -> v.type().value).sum();
            } finally {
                lock.unlock();
            }
        }

        void addComment(Comment c) { comments.add(c); }
        List<Comment> comments() { return List.copyOf(comments); }
    }

    static final class Question extends Post {
        final String title;
        final List<String> tags;
        private final List<Answer> answers = new CopyOnWriteArrayList<>();
        private volatile Answer accepted;                              // written only under lock

        Question(String id, long seq, User author, String title, String body, List<String> tags, Instant at) {
            super(id, seq, author, body, at);
            this.title = title;
            this.tags = tags;
        }

        @Override int upvoteReward(ReputationPolicy p) { return p.questionUpvote(); }

        void addAnswer(Answer a) { answers.add(a); }
        List<Answer> answers() { return List.copyOf(answers); }
        Answer accepted() { return accepted; }

        // At most one accepted answer. Switching undoes the old award before giving the new one.
        boolean accept(Answer a, ReputationPolicy p) {
            lock.lock();
            try {
                if (accepted == a) return false;
                if (accepted != null) award(accepted, p, -1);
                award(a, p, +1);
                accepted = a;
                return true;
            } finally {
                lock.unlock();
            }
        }

        private void award(Answer a, ReputationPolicy p, int sign) {
            if (a.author == author) return;                            // accepting your own answer earns nothing
            a.author.addEarned(sign * p.acceptToAnswerer());
            author.addEarned(sign * p.acceptToAccepter());
        }
    }

    static final class Answer extends Post {
        final Question question;

        Answer(String id, long seq, User author, Question question, String body, Instant at) {
            super(id, seq, author, body, at);
            this.question = question;
        }

        @Override int upvoteReward(ReputationPolicy p) { return p.answerUpvote(); }
    }

    // ========== read models: snapshots, so sorting never sees a score change mid-sort ==========
    record QuestionSummary(String id, long seq, String title, int score, Instant createdAt, List<String> tags) {
        @Override public String toString() { return id + " [" + score + "] " + title + " " + tags; }
    }

    record AnswerView(String id, String authorId, int score, boolean accepted, Instant createdAt, long seq) {
        @Override public String toString() { return id + " by " + authorId + " [" + score + "]" + (accepted ? " accepted" : ""); }
    }

    // ========== service ==========
    static final class QaForum {
        static final int MAX_TAGS = 5;
        private static final Pattern HANDLE = Pattern.compile("[a-z0-9_]{2,20}");
        private static final Pattern TAG = Pattern.compile("[a-z0-9][a-z0-9+#.-]{0,24}");
        private static final Comparator<QuestionSummary> SCORE_THEN_NEWEST =
                Comparator.comparingInt(QuestionSummary::score).reversed()
                        .thenComparing(QuestionSummary::createdAt, Comparator.reverseOrder())
                        .thenComparing(QuestionSummary::seq, Comparator.reverseOrder());
        private static final Comparator<AnswerView> ACCEPTED_THEN_SCORE =
                Comparator.comparing((AnswerView v) -> !v.accepted())          // false sorts first: accepted on top
                        .thenComparing(Comparator.comparingInt(AnswerView::score).reversed())
                        .thenComparing(AnswerView::createdAt)
                        .thenComparingLong(AnswerView::seq);

        private final Clock clock;
        private final ReputationPolicy policy;
        private final Map<String, User> users = new ConcurrentHashMap<>();
        private final Map<String, Post> posts = new ConcurrentHashMap<>();
        private final Map<String, Set<String>> tagIndex = new ConcurrentHashMap<>();   // tag -> question ids
        private final Map<String, Set<String>> wordIndex = new ConcurrentHashMap<>();  // title word -> question ids
        private final AtomicLong questionSeq = new AtomicLong();
        private final AtomicLong answerSeq = new AtomicLong();
        private final AtomicLong commentSeq = new AtomicLong();

        QaForum(Clock clock, ReputationPolicy policy) {
            this.clock = Objects.requireNonNull(clock);
            this.policy = Objects.requireNonNull(policy);
        }

        User register(String handle) {
            if (handle == null || !HANDLE.matcher(handle).matches())
                throw new InvalidInputException("bad handle '" + handle + "'");
            User u = new User(handle);
            if (users.putIfAbsent(handle, u) != null) throw new InvalidInputException("handle taken: " + handle);
            return u;
        }

        Question ask(String userId, String title, String body, List<String> rawTags) {
            User author = user(userId);
            String t = requireText(title, "title", 150);
            String b = requireText(body, "body", 10_000);
            List<String> tags = normaliseTags(rawTags);
            long seq = questionSeq.incrementAndGet();
            Question q = new Question("Q" + seq, seq, author, t, b, tags, clock.instant());
            posts.put(q.id, q);                                        // publish first, index after:
            for (String tag : tags) postings(tagIndex, tag).add(q.id); // a search hit always resolves
            for (String w : words(t)) postings(wordIndex, w).add(q.id);
            return q;
        }

        Answer answer(String userId, String questionId, String body) {
            User author = user(userId);
            Question q = question(questionId);
            String b = requireText(body, "body", 10_000);
            long seq = answerSeq.incrementAndGet();
            Answer a = new Answer("A" + seq, seq, author, q, b, clock.instant());
            posts.put(a.id, a);
            q.addAnswer(a);
            return a;
        }

        Comment comment(String userId, String postId, String text) {
            User u = user(userId);
            Post p = post(postId);
            boolean ownThread = p.author == u || (p instanceof Answer a && a.question.author == u);
            if (!ownThread) requirePrivilege(u, Privilege.COMMENT);
            Comment c = new Comment("C" + commentSeq.incrementAndGet(), p.id, u.id,
                    requireText(text, "comment", 600), clock.instant());
            p.addComment(c);
            return c;
        }

        VoteType vote(String userId, String postId, VoteType type) {
            User voter = user(userId);
            Post p = post(postId);
            if (type == null) throw new InvalidInputException("vote type is null");
            if (p.author == voter) throw new NotAllowedException(userId + " cannot vote on own post " + postId);
            if (type == VoteType.UP) requirePrivilege(voter, Privilege.UPVOTE);
            if (type == VoteType.DOWN) requirePrivilege(voter, Privilege.DOWNVOTE);
            return p.applyVote(voter.id, type, clock.instant(), policy);
        }

        boolean accept(String userId, String answerId) {
            User u = user(userId);
            if (!(post(answerId) instanceof Answer a)) throw new InvalidInputException(answerId + " is not an answer");
            if (a.question.author != u)
                throw new NotAllowedException("only " + a.question.author.id + " can accept answers on " + a.question.id);
            return a.question.accept(a, policy);
        }

        // AND of all tags and all title keywords; at least one term needed.
        List<QuestionSummary> search(Collection<String> rawTags, String keywords) {
            record Posting(Set<String> ids, int size) {}
            List<Posting> terms = new ArrayList<>();
            for (String raw : rawTags) {
                Set<String> ids = tagIndex.getOrDefault(normaliseTag(raw), Set.of());
                terms.add(new Posting(ids, ids.size()));
            }
            for (String w : words(keywords == null ? "" : keywords)) {
                Set<String> ids = wordIndex.getOrDefault(w, Set.of());
                terms.add(new Posting(ids, ids.size()));
            }
            if (terms.isEmpty()) throw new InvalidInputException("search needs a tag or a keyword");
            terms.sort(Comparator.comparingInt(Posting::size));        // start from the rarest term
            Set<String> hits = new HashSet<>(terms.get(0).ids());
            for (int i = 1; i < terms.size() && !hits.isEmpty(); i++) hits.retainAll(terms.get(i).ids());
            return hits.stream()
                    .map(id -> (Question) posts.get(id))
                    .map(q -> new QuestionSummary(q.id, q.seq, q.title, q.score(), q.createdAt, q.tags))
                    .sorted(SCORE_THEN_NEWEST)
                    .toList();
        }

        List<AnswerView> answers(String questionId) {
            Question q = question(questionId);
            Answer acc = q.accepted();                                 // read once: one consistent answer
            return q.answers().stream()
                    .map(a -> new AnswerView(a.id, a.author.id, a.score(), a == acc, a.createdAt, a.seq))
                    .sorted(ACCEPTED_THEN_SCORE)
                    .toList();
        }

        int reputation(String userId) { return policy.shown(user(userId).earned()); }

        Post post(String id) {
            Post p = id == null ? null : posts.get(id);
            if (p == null) throw new NotFoundException("no post " + id);
            return p;
        }

        Question question(String id) {
            if (post(id) instanceof Question q) return q;
            throw new NotFoundException("no question " + id);
        }

        User user(String id) {
            User u = id == null ? null : users.get(id);
            if (u == null) throw new NotFoundException("no user " + id);
            return u;
        }

        private void requirePrivilege(User u, Privilege p) {
            int have = reputation(u.id), need = policy.threshold(p);
            if (have < need)
                throw new InsufficientReputationException(u.id + " has " + have + ", " + p + " needs " + need);
        }

        static List<String> normaliseTags(List<String> raw) {
            if (raw == null) throw new InvalidInputException("tags are required");
            Set<String> out = new LinkedHashSet<>();                   // dedupe after normalising, keep order
            for (String t : raw) out.add(normaliseTag(t));
            if (out.isEmpty() || out.size() > MAX_TAGS)
                throw new InvalidInputException("need 1-" + MAX_TAGS + " distinct tags, got " + out.size());
            return List.copyOf(out);
        }

        static String normaliseTag(String raw) {
            if (raw == null) throw new InvalidInputException("tag is null");
            String t = raw.strip().toLowerCase(Locale.ROOT).replaceAll("\\s+", "-");
            if (!TAG.matcher(t).matches()) throw new InvalidInputException("bad tag '" + raw + "'");
            return t;
        }

        static List<String> words(String text) {
            List<String> out = new ArrayList<>();
            for (String w : text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) if (!w.isEmpty()) out.add(w);
            return out;
        }

        private static Set<String> postings(Map<String, Set<String>> index, String key) {
            return index.computeIfAbsent(key, k -> ConcurrentHashMap.newKeySet());
        }

        private static String requireText(String s, String field, int max) {
            if (s == null || s.isBlank()) throw new InvalidInputException(field + " is blank");
            String t = s.strip();
            if (t.length() > max) throw new InvalidInputException(field + " longer than " + max);
            return t;
        }
    }

    // ========== driver ==========
    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-11T09:00:00Z"), ZoneOffset.UTC);
        QaForum forum = new QaForum(clock, ReputationPolicy.defaults());
        for (String h : List.of("alice", "bob", "carol", "dave", "erin", "frank")) forum.register(h);

        System.out.println("-- ask: tags are trimmed, lowercased, de-duplicated");
        Question q1 = forum.ask("alice", "How to reverse a linked list in Java", "Iterative or recursive?",
                List.of("Java", " Linked List ", "java"));
        clock.advance(Duration.ofMinutes(10));
        Question q2 = forum.ask("bob", "HashMap vs TreeMap ordering", "When is iteration order defined?",
                List.of("java", "hashmap", "collections"));
        clock.advance(Duration.ofMinutes(10));
        Question q3 = forum.ask("carol", "Reverse words in a string", "Without split()?", List.of("java", "string"));
        clock.advance(Duration.ofMinutes(10));
        Question q4 = forum.ask("dave", "Python list reverse vs slicing", "Which one copies?", List.of("python"));
        for (Question q : List.of(q1, q2, q3, q4)) System.out.println(q.id + " " + q.tags + " at " + q.createdAt);

        System.out.println("-- answers on " + q1.id);
        clock.advance(Duration.ofMinutes(10));
        Answer a1 = forum.answer("bob", q1.id, "Three pointers: prev, curr, next.");
        clock.advance(Duration.ofMinutes(10));
        Answer a2 = forum.answer("carol", q1.id, "Recursion: reverse the rest, then fix two links.");
        clock.advance(Duration.ofMinutes(10));
        Answer a3 = forum.answer("alice", q1.id, "Answering my own question: a stack also works.");
        System.out.println(a1.id + " by bob, " + a2.id + " by carol, " + a3.id + " by alice");

        System.out.println("-- votes: question +3, answer +8, downvote -1 to the author");
        for (String v : List.of("bob", "carol", "dave")) forum.vote(v, q1.id, VoteType.UP);
        forum.vote("carol", q2.id, VoteType.UP);
        forum.vote("alice", a1.id, VoteType.UP);
        forum.vote("erin", a2.id, VoteType.UP);
        forum.vote("dave", a2.id, VoteType.UP);
        System.out.println("scores " + q1.id + "=" + q1.score() + " " + q2.id + "=" + q2.score()
                + " " + a1.id + "=" + a1.score() + " " + a2.id + "=" + a2.score());
        System.out.println("rep " + board(forum));
        System.out.println("alice DOWN on " + a2.id + " -> " + forum.vote("alice", a2.id, VoteType.DOWN)
                + ", score " + a2.score() + ", carol " + forum.reputation("carol"));
        System.out.println("alice UP on " + a2.id + " -> " + forum.vote("alice", a2.id, VoteType.UP)
                + ", score " + a2.score() + ", carol " + forum.reputation("carol"));
        System.out.println("alice UP again -> " + forum.vote("alice", a2.id, VoteType.UP)
                + ", score " + a2.score() + ", carol " + forum.reputation("carol"));

        System.out.println("-- accept: asker only, one accepted answer, switching moves the award");
        attempt(() -> forum.accept("bob", a2.id));
        forum.accept("alice", a2.id);
        System.out.println("accepted " + a2.id + ": carol " + forum.reputation("carol") + ", alice " + forum.reputation("alice"));
        forum.accept("alice", a1.id);
        System.out.println("switched to " + a1.id + ": carol " + forum.reputation("carol") + ", bob "
                + forum.reputation("bob") + ", alice " + forum.reputation("alice"));
        System.out.println("accept " + a1.id + " again changes nothing: " + forum.accept("alice", a1.id));
        System.out.println("answers on " + q1.id + ": " + forum.answers(q1.id));

        System.out.println("-- comments: need 5 rep, except on your own thread");
        attempt(() -> forum.comment("erin", q1.id, "Is the list doubly linked?"));
        forum.comment("dave", q4.id, "Python 3.12, if that matters.");
        forum.comment("alice", a1.id, "Thanks, this is the clearest one.");
        forum.comment("bob", a2.id, "Watch the stack depth for long lists.");
        System.out.println("comments " + q4.id + "=" + q4.comments().size() + " " + a1.id + "=" + a1.comments().size()
                + " " + a2.id + "=" + a2.comments().get(0).authorId() + ":" + a2.comments().get(0).id());

        System.out.println("-- search: AND of tags and title words, score desc then newest");
        System.out.println("tag java        -> " + forum.search(List.of("java"), ""));
        System.out.println("tag ' JAVA '    -> " + ids(forum.search(List.of(" JAVA "), null)));
        System.out.println("java+linked-list-> " + ids(forum.search(List.of("java", "linked list"), null)));
        System.out.println("word reverse    -> " + ids(forum.search(List.of(), "Reverse")));
        System.out.println("java + reverse  -> " + ids(forum.search(List.of("java"), "reverse")));
        System.out.println("tag rust        -> " + ids(forum.search(List.of("rust"), null)));

        System.out.println("-- reputation floor: events are summed, the floor is applied on read");
        Question q5 = forum.ask("frank", "Why does my code not work", "It just fails.", List.of("java"));
        forum.vote("alice", q5.id, VoteType.DOWN);
        forum.vote("bob", q5.id, VoteType.DOWN);
        System.out.println("two downvotes: frank " + forum.reputation("frank") + " (earned " + forum.user("frank").earned() + ")");
        forum.vote("bob", q5.id, VoteType.DOWN);
        System.out.println("bob retracts: frank " + forum.reputation("frank"));
        forum.vote("carol", q5.id, VoteType.UP);
        forum.vote("dave", q5.id, VoteType.UP);
        System.out.println("two upvotes: frank " + forum.reputation("frank") + ", " + q5.id + " score " + q5.score());

        System.out.println("-- edge cases");
        attempt(() -> forum.vote("alice", q1.id, VoteType.UP));
        attempt(() -> forum.vote("erin", a2.id, VoteType.DOWN));
        attempt(() -> forum.ask("bob", "Too many tags", "body", List.of("a", "b", "c", "d", "e", "f")));
        attempt(() -> forum.ask("bob", "No tags", "body", List.of()));
        attempt(() -> forum.ask("bob", "Bad tag", "body", List.of("c++ / rust")));
        attempt(() -> forum.ask("bob", "   ", "body", List.of("java")));
        attempt(() -> forum.answer("bob", "Q99", "hello"));
        attempt(() -> forum.answer("bob", a1.id, "an answer to an answer"));
        attempt(() -> forum.accept("alice", q2.id));
        attempt(() -> forum.vote("ghost", q1.id, VoteType.UP));
        attempt(() -> forum.register("bob"));
        attempt(() -> forum.search(List.of(), "  "));

        System.out.println("-- final reputation");
        System.out.println(board(forum));

        System.out.println("-- concurrency: 200 users vote at once, every 4th/5th clicks again to retract");
        concurrencyDemo(forum, clock);
    }

    static void concurrencyDemo(QaForum forum, MutableClock clock) throws Exception {
        clock.advance(Duration.ofHours(1));
        Question q = forum.ask("alice", "Thread-safe counter in Java", "Many writers, one total.",
                List.of("java", "concurrency"));
        Answer a = forum.answer("erin", q.id, "AtomicInteger, or LongAdder under heavy contention.");
        int aliceBefore = forum.user("alice").earned(), erinBefore = forum.user("erin").earned();
        List<String> voters = new ArrayList<>();
        for (int i = 1; i <= 200; i++) voters.add(forum.register(String.format("v%03d", i)).id);

        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < voters.size(); i++) {
                String v = voters.get(i);
                int n = i + 1;
                pool.submit(() -> {
                    start.await();
                    forum.vote(v, a.id, VoteType.UP);
                    forum.vote(v, q.id, VoteType.UP);
                    if (n % 4 == 0) forum.vote(v, a.id, VoteType.UP);     // second click = retract
                    if (n % 5 == 0) forum.vote(v, q.id, VoteType.UP);
                    return null;
                });
            }
            start.countDown();
        }                                                                  // close() waits for every task

        int erinGain = forum.user("erin").earned() - erinBefore;
        int aliceGain = forum.user("alice").earned() - aliceBefore;
        System.out.println(a.id + ": score " + a.score() + ", stored votes " + a.storedVoteSum()
                + ", erin gained " + erinGain + " (expected " + 150 * 8 + ")");
        System.out.println(q.id + ": score " + q.score() + ", stored votes " + q.storedVoteSum()
                + ", alice gained " + aliceGain + " (expected " + 160 * 3 + ")");
        System.out.println("erin " + forum.reputation("erin") + ", alice " + forum.reputation("alice"));
    }

    static String board(QaForum forum) {
        StringJoiner j = new StringJoiner(" ");
        for (String h : List.of("alice", "bob", "carol", "dave", "erin", "frank")) j.add(h + "=" + forum.reputation(h));
        return j.toString();
    }

    static List<String> ids(List<QuestionSummary> list) {
        return list.stream().map(QuestionSummary::id).toList();
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (QaException e) {
            System.out.println(e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }
}
```

```output
-- ask: tags are trimmed, lowercased, de-duplicated
Q1 [java, linked-list] at 2026-12-11T09:00:00Z
Q2 [java, hashmap, collections] at 2026-12-11T09:10:00Z
Q3 [java, string] at 2026-12-11T09:20:00Z
Q4 [python] at 2026-12-11T09:30:00Z
-- answers on Q1
A1 by bob, A2 by carol, A3 by alice
-- votes: question +3, answer +8, downvote -1 to the author
scores Q1=3 Q2=1 A1=1 A2=2
rep alice=10 bob=12 carol=17 dave=1 erin=1 frank=1
alice DOWN on A2 -> DOWN, score 1, carol 16
alice UP on A2 -> UP, score 3, carol 25
alice UP again -> NONE, score 2, carol 17
-- accept: asker only, one accepted answer, switching moves the award
NotAllowedException - only alice can accept answers on Q1
accepted A2: carol 29, alice 11
switched to A1: carol 17, bob 24, alice 11
accept A1 again changes nothing: false
answers on Q1: [A1 by bob [1] accepted, A2 by carol [2], A3 by alice [0]]
-- comments: need 5 rep, except on your own thread
InsufficientReputationException - erin has 1, COMMENT needs 5
comments Q4=1 A1=1 A2=bob:C3
-- search: AND of tags and title words, score desc then newest
tag java        -> [Q1 [3] How to reverse a linked list in Java [java, linked-list], Q2 [1] HashMap vs TreeMap ordering [java, hashmap, collections], Q3 [0] Reverse words in a string [java, string]]
tag ' JAVA '    -> [Q1, Q2, Q3]
java+linked-list-> [Q1]
word reverse    -> [Q1, Q4, Q3]
java + reverse  -> [Q1, Q3]
tag rust        -> []
-- reputation floor: events are summed, the floor is applied on read
two downvotes: frank 1 (earned -2)
bob retracts: frank 1
two upvotes: frank 6, Q5 score 1
-- edge cases
NotAllowedException - alice cannot vote on own post Q1
InsufficientReputationException - erin has 1, DOWNVOTE needs 10
InvalidInputException - need 1-5 distinct tags, got 6
InvalidInputException - need 1-5 distinct tags, got 0
InvalidInputException - bad tag 'c++ / rust'
InvalidInputException - title is blank
NotFoundException - no post Q99
NotFoundException - no question A1
InvalidInputException - Q2 is not an answer
NotFoundException - no user ghost
InvalidInputException - handle taken: bob
InvalidInputException - search needs a tag or a keyword
-- final reputation
alice=11 bob=24 carol=17 dave=1 erin=1 frank=6
-- concurrency: 200 users vote at once, every 4th/5th clicks again to retract
A4: score 150, stored votes 150, erin gained 1200 (expected 1200)
Q6: score 160, stored votes 160, alice gained 480 (expected 480)
erin 1201, alice 491
```

Output check karo:

- **Tags**: `["Java", " Linked List ", "java"]` → trim + lowercase + space→`-` → `java`, `linked-list`, `java`; `LinkedHashSet` duplicate hata ke order rakhta hai → `[java, linked-list]`. Clock har question pe 10 minute aage: 09:00, 09:10, 09:20, 09:30 (2026-12-11, Friday, UTC).
- **Pehle votes**: Q1 pe teen upvotes → alice 1 + 9 = 10. Q2 pe carol ka upvote (+3) aur A1 pe alice ka (+8) → bob 1 + 11 = 12. A2 pe erin aur dave → carol 1 + 16 = 17. erin aur dave ki reputation 1 hai par upvote ka threshold 1 hai, toh chal gaya.
- **Vote change**: alice (rep 10, downvote threshold 10) DOWN on A2: score 2 → 1, carol 17 − 1 = 16. Phir UP: switch, score +2 = 3, carol −(−1) + 8 = +9 → 25. Phir UP dobara: retract, score 2, carol −8 → 17. Teen clicks ke baad carol wahin jahan shuru hui thi.
- **Accept**: bob asker nahi → `NotAllowedException`. alice ne A2 accept kiya → carol +12 = 29, alice +1 = 11. Switch to A1 → carol −12 = 17, bob +12 = 24, alice −1 +1 = 11. Same answer dobara → `false`, kuch nahi badla.
- **Answers order**: A1 ka score 1 hai, A2 ka 2, phir bhi A1 upar kyunki accepted. Uske baad A2 [2], A3 [0].
- **Comments**: erin (rep 1) ka Q1 pe comment → privilege fail. dave (rep 1) apne hi Q4 pe → allowed (own thread). Ids C1 (dave), C2 (alice), C3 (bob).
- **Search**: `java` → Q1 [3], Q2 [1], Q3 [0]. `" JAVA "` bhi wahi (search bhi tag normalise karta hai). `java + linked list` → sirf Q1. `Reverse` keyword → Q1 [3], phir Q4 aur Q3 dono score 0: Q4 09:30 wala newer, toh pehle. `java + reverse` → Q1, Q3 (Q4 python hai). `rust` → khaali.
- **Floor**: frank ke Q5 pe do downvotes → earned −2, dikhta `max(1, 1 − 2)` = 1. bob ka retract → earned −1, dikhta `max(1, 0)` = 1. carol aur dave ke upvotes (question, +3 each) → earned 5, dikhta 6. Q5 ka score −2 + 1 + 2 = 1.
- **Edge cases**: self-vote, low-rep downvote, 6 tags, 0 tags, invalid tag, blank title, unknown question, answer ko question samajhna (`A1`), question ko answer samajhna (`Q2`), unknown user, duplicate handle, khaali search.
- **Concurrency**: 200 voters. A4 pe sabne UP kiya, har 4th (50 log) ne dobara click karke retract → 150. Q6 pe har 5th (40 log) ne retract → 160. erin ko 150 × 8 = 1200 (1 + 1200 = 1201), alice ko 160 × 3 = 480 (11 + 480 = 491). Stored votes ka sum score ke barabar. Threads ka order har run alag hai, par har user ki apni sequence ek hi thread mein hai aur effects jod (commutative) hain, toh final numbers fixed.

## Walkthrough

### `vote` ka flow

```mermaid
sequenceDiagram
    participant C as Caller
    participant F as QaForum
    participant P as Answer A2
    participant U as User carol
    C->>F: vote(alice, A2, UP)
    F->>F: user and post exist, not own post
    F->>F: requirePrivilege(alice, UPVOTE)
    F->>P: applyVote(alice, UP, now, policy)
    P->>P: lock, from = DOWN, to = UP
    P->>P: votes.put, score += 2
    P->>U: addEarned(8 - (-1))
    P-->>F: UP, then unlock
    F-->>C: UP
```

1. **Service checks** (lock ke bahar): user aur post exist karein, self-vote nahi, privilege (UP ke liye `UPVOTE`, DOWN ke liye `DOWNVOTE`). Ye sirf immutable data (author) aur voter ki reputation padhte hain.
2. **`Post.applyVote`** post ke lock ke andar: purana vote padho, `to` nikaalo (toggle rule), map update, score update, author ka `earned` update. Teeno ek critical section mein.
3. Return resulting `VoteType`, taaki UI button ki state dikha sake (UP highlighted / none).

### `accept` ka flow

1. `post(answerId) instanceof Answer a`: Q-id diya toh `InvalidInputException`.
2. `a.question.author != user` → `NotAllowedException` (message mein asker ka naam).
3. `Question.accept(a)` question ke lock mein: no-op check, purane ka `award(−1)`, naye ka `award(+1)`, `accepted = a`. `award` self-accept skip karta hai, aur asker ko accepter bonus usi ke saath deta/leta hai.

### Search ka flow

`search(["java", "linked list"], null)`:

1. Tags normalise: `java`, `linked-list`. Postings: `java` → {Q1, Q2, Q3}, `linked-list` → {Q1}.
2. Size se sort: `linked-list` (1) pehle. `hits = {Q1}`, phir `retainAll({Q1,Q2,Q3})` → {Q1}.
3. Snapshot + sort → `[Q1]`.

Keyword `"Reverse"` → `words()` lowercase karke `reverse`. `wordIndex["reverse"]` = {Q1, Q3, Q4} (Q4 ka title "Python list reverse vs slicing"). Sort: Q1 (3), phir score-0 wale newest pehle: Q4 (09:30), Q3 (09:20).

### `answers(questionId)` ka order

`q.accepted()` **ek baar** padh ke local variable mein. Har `AnswerView` mein `accepted = (a == acc)`. Agar har answer ke liye alag se `q.accepted()` padhte aur beech mein switch ho jaata, toh do answers "accepted" dikh sakte the. Comparator: `!accepted` (false pehle, yaani accepted upar) → score desc → `createdAt` asc → seq.

### Har class kyun hai

- `Post` taaki vote ka logic ek jagah ho; `Question`/`Answer` sirf apna farak rakhein.
- `Vote` record mein `castAt` bhi hai: audit, "recent votes", ya "vote 5 minute ke baad lock ho jaata hai" jaisa rule baad mein lag sake.
- `ReputationPolicy` taaki numbers data hon.
- `QuestionSummary`/`AnswerView` taaki bahar live mutable objects na jaayein aur sort stable snapshot pe ho.
- `QaForum` patla orchestrator: validate, privilege, delegate, index.

## Concurrency

### Kya bigad sakta hai

Ek vote teen cheezein badalta hai: post ka votes map, post ka score, author ki reputation. Bina locking ke:

1. **Lost update on score**: do threads `score += 1` ek saath, ek increment gaya. 200 votes, score 197.
2. **Double toggle**: user ka "UP" aur "UP again" (retract) do threads pe (double-click, mobile retry). Dono ne `from = NONE` padha, dono ne UP lagaya: map mein ek vote, par score +2 aur author +16 (answer pe 8 × 2).
3. **Score aur reputation alag-alag**: score update hua, thread preempt hua, reputation abhi nahi. Agar beech mein koi exception ya crash, toh dono hamesha ke liye mismatch.
4. **Corrupt `HashMap`**: votes map pe concurrent `put/remove`.
5. **Accept race**: asker ne do tabs se A1 aur A2 ek saath accept kiye. Dono ne `accepted == null` dekha: dono authors ko +12, asker ko +2, aur `accepted` mein sirf ek.

### Humara fix: lock per post, reputation atomic add, sab ek critical section mein

| Concern | Mechanism |
|---|---|
| Votes map + score + author reputation ek saath | `Post.applyVote` poora `post.lock` ke andar |
| Ek user ki reputation kai posts se ek saath badle | `User.earned` ek `AtomicInteger`, `addAndGet` |
| Accept switch | `Question.accept` question ke lock mein (wahi lock jo question ke votes guard karta hai) |
| Alag posts parallel | Har post ka apna `ReentrantLock` |
| Registry aur ids | `ConcurrentHashMap.putIfAbsent` (duplicate handle atomic reject), `AtomicLong` |
| Index | `ConcurrentHashMap` + `ConcurrentHashMap.newKeySet()` postings; `computeIfAbsent` atomic |
| Answers aur comments lists | `CopyOnWriteArrayList` (reads bahut, writes kam) |
| Readers | `score` aur `accepted` `volatile` (sirf lock ke andar likhe jaate hain); search/listing snapshot lete hain |

**Ordering kyun safe hai**: lock ke andar order hai (1) purana vote padho, (2) map update, (3) score update, (4) author ka `addAndGet`. Kyunki same post ka koi doosra vote lock ke bina andar aa hi nahi sakta, (1) se (4) tak ka "from" kabhi stale nahi hota, aur ek vote ka score-delta aur rep-delta **hamesha jode mein** lagte hain. Reputation `AtomicInteger` isliye ki **doosre posts** ke locks bhi usi user ko badalte hain (alice ke Q6 aur Q1 pe parallel votes). Wo adds commutative hain, toh unka order maayne nahi rakhta, aur koi lost update nahi.

Nested lock kahin nahi: vote sirf ek post lock leta hai, accept sirf question lock. User pe koi lock nahi (atomic hai). Toh lock ordering ka sawaal hi nahi, deadlock impossible ([mt-11](#/topic/mt-11)).

Demo isko prove karta hai: 200 voters, 8 threads, toggles ke saath, phir bhi score = stored votes ka sum = 150 / 160, aur reputation gain exactly 1200 / 480. `applyVote` se lock hata do toh ye numbers run-to-run hilne lagte hain.

### Kya ye "ek pal ka" consistent view hai?

Ek reader agar **lock ke bahar** pehle `a.score()` aur phir `reputation(erin)` padhe, toh beech mein ek vote aa sakta hai: score naya, reputation purani (ya ulta). Har ek value apne aap mein sahi hai, aur quiescence pe invariant `earned = Σ effects` pakka hai. Display ke liye ye kaafi hai. Agar strict snapshot chahiye (jaise audit report), toh reader bhi post ka lock le, ya reputation events ko ek append-only log se derive karo.

### Privilege check lock ke bahar kyun?

`requirePrivilege` voter ki reputation padhta hai, jo doosre posts se badal rahi ho sakti hai. Check-then-act race hai: check ke waqt 10, apply ke waqt 9. Hum ise accept karte hain kyunki privilege ek soft gate hai, invariant nahi. Strict chahiye toh voter ka lock bhi lena padega (post lock ke saath **fixed order** mein), jo complexity aur contention badhata hai; interview mein ye trade-off bol dena kaafi hai.

### Alternatives

| Approach | Pros | Cons |
|---|---|---|
| Lock per post (humara) | Simple, vote + score + rep atomic, posts parallel | Ek viral post pe sab threads ek lock pe |
| `synchronized` poore service pe | Sabse simple, galti mushkil | Saare posts ek line mein |
| Optimistic: votes `ConcurrentHashMap.compute(voter, ...)` + `AtomicInteger score` | Lock-free | Map update aur score/rep update alag steps; crash/exception beech mein = mismatch; retract race mushkil |
| Single writer per post (queue/actor) | Koi lock nahi, order clear | Async API, har post ka queue |
| DB: `votes(user_id, post_id)` PK + same transaction mein `UPDATE posts SET score = score + ?` aur reputation | Durable, multi-instance | DB round-trips; hot post pe row lock contention ([sql-15](#/topic/sql-15)) |

::: interview
"Ek post pe lakhon votes aayein toh?" Vote table `(user_id, post_id)` primary key ke saath source of truth (duplicate vote DB khud rok deta hai). Score aur reputation ko har vote pe sync update karne ki jagah vote events Kafka pe ([hld-18](#/topic/hld-18)), aur ek consumer batch mein score/reputation aggregate kare: eventually consistent, par hot row pe contention nahi. Mobile ka double-tap idempotency key se dedupe ([hld-17](#/topic/hld-17)). Top questions ka "score then newest" feed cache mein, leaderboard sorted set mein ([hld-d16](#/topic/hld-d16)).
:::

## Extensions the interviewer will ask for

### 1. "Badges do" (Observer)

`ForumListener` interface: `onVoteChanged(post, from, to)`, `onAccepted(question, answer)`. `QaForum` listeners ki `CopyOnWriteArrayList` rakhe aur **lock release hone ke baad** fire kare (listener slow ho ya exception de toh post ka lock na atke). `BadgeService` ek listener hai: answer score 10 pahuncha → "nice-answer" badge, pehla accepted answer → "helper". Badge award idempotent rakho (`Set<badge>` per user, `add` false lautaye toh dobara notify nahi). Pattern detail: [lld-09](#/topic/lld-09).

```java nocheck
interface ForumListener {
    default void onVoteChanged(Post post, VoteType from, VoteType to) {}
    default void onAccepted(Question q, Answer a) {}
}

final class BadgeService implements ForumListener {
    private final Map<String, Set<String>> badges = new ConcurrentHashMap<>();

    @Override public void onVoteChanged(Post post, VoteType from, VoteType to) {
        if (post instanceof Answer && post.score() >= 10) give(post.author.id, "nice-answer");
    }

    private void give(String userId, String badge) {
        if (badges.computeIfAbsent(userId, k -> ConcurrentHashMap.newKeySet()).add(badge))
            System.out.println(userId + " earned " + badge);      // first time only
    }
}
```

### 2. "Bounty add karo"

Asker `offerBounty(questionId, amount)`: reputation ≥ amount chahiye, amount turant `earned` se kat jaata hai (escrow), question pe `bounty` aur `bountyEndsAt = clock.instant() + 7 days`. `awardBounty(answerId)` sirf asker, sirf deadline se pehle, sirf ek baar: answer author ko `+amount`. Deadline nikal gayi toh policy decide kare (highest-score answer ko aadha, ya kisi ko nahi). Ek naya `ReputationPolicy` field `minBounty`. Escrow pehle kaato, warna asker do bounties ke liye ek hi reputation daav pe laga dega.

### 3. "Duplicate question close karo"

`close(questionId, duplicateOfId, closerId)`: `CloseReason` enum (`DUPLICATE`, `OFF_TOPIC`), privilege `CLOSE` (jaise ≥ 500, policy mein). Closed question pe `answer` → `NotAllowedException`, par votes/comments chalte rahein. Duplicate ki chain follow karo (`Q9 → Q4 → Q1`) aur cycle roko. Search mein closed questions neeche ya filter.

### 4. "Edit history rakho"

Body/title ko `Post` mein ek `List<Revision>` bana do: `record Revision(int no, String title, String body, String editorId, Instant at)`. Current = last revision. Edit post ke lock mein, `no` badhao. Title badla toh word index se purane words hatao aur naye jodo (pehle naya add, phir purana remove, taaki beech mein search se question gayab na ho). Rollback = naya revision jisme purana content ho (history append-only).

### 5. "Comments pe bhi upvote" / "downvoter ki bhi −1"

Comment ko vote chahiye par reputation nahi: `Votable` interface (`applyVote`) nikaalo jise `Post` aur `Comment` implement karein, reward `0`. Downvoter penalty: `ReputationPolicy.downvoteCostToVoter`, aur `applyVote` mein voter ka bhi `addEarned(cost(to) − cost(from))` usi lock ke andar. Formula wahi, sirf ek aur term.

### 6. "Search ko better karo"

- Prefix search ("rev" → reverse): word index ki jagah `TreeMap<String, Set<String>>` aur `subMap(prefix, prefix + Character.MAX_VALUE)`, ya trie ([hld-d12](#/topic/hld-d12)).
- Body bhi search ho, stop-words hatao, stemming ("reversing" → "reverse"), ranking TF-IDF/BM25 se: ab ye asli search engine hai ([hld-25](#/topic/hld-25)).
- Pagination: `(score, createdAt, id)` cursor, offset nahi.

## Common mistakes

- **Vote change pe sirf naya effect jodna**: DOWN → UP pe +8 diya par −1 wapas nahi kiya. Formula hamesha `effect(new) − effect(old)`.
- **Retract handle na karna**: same button dobara dabane pe doosra UP count ho gaya; "ek user ek vote" toot gaya.
- **Self-vote / self-accept bonus bhool jaana**: khud ko reputation dene ka raasta.
- **Accept switch mein purana award na hatana**: dono answer authors ke paas +12, asker ko +2.
- **Floor har event pe**: retract se free reputation, aur concurrent result order-dependent. Rule likho aur sum + clamp-on-read rakho (ya per-event clamp chuno par trade-off bolo).
- **Tags normalise na karna**: `Java`, `java`, `java ` teen alag tags; search aadhe results deta hai.
- **Search mein live score se sort**: concurrent votes ke beech comparator inconsistent. Snapshot record pe sort.
- **Index pehle, `posts.put` baad mein**: search ko id milti hai par post nahi (NPE).
- **Score `AtomicInteger`, votes `ConcurrentHashMap`, koi common lock nahi**: dono alag-alag atomic, saath mein nahi; double toggle aur mismatch.
- **Reputation numbers code mein hardcode**: rule badla toh poora code chhaanna padta hai. Policy as data.
- **Service mein `println`**: values lautao, printing driver ka kaam.

## Quick recap

- `Post` abstract base: votes map, score, comments, lock, `applyVote`; `Question`/`Answer` sirf `upvoteReward` (3 / 8) aur apne fields.
- Vote key (user, post); same click = retract; change = `score += to − from`, `rep += effect(to) − effect(from)`.
- Self-vote mana; downvote ke liye 10 rep, comment ke liye 5 (apne thread pe free).
- Accept: sirf asker, ek accepted, switch = purana award ulta + naya; self-accept pe kuch nahi.
- `ReputationPolicy` record = points + floor + thresholds, data mein.
- Floor on read: `shown = max(1, 1 + Σ events)`; retract exact ulta, concurrent result order-independent.
- Inverted index tag → ids, word → ids; AND = rarest set se `retainAll`; snapshot pe sort (score desc, newest).
- Answers: accepted pehle, phir score desc, phir purana.
- Concurrency: per-post lock ke andar map + score + author `AtomicInteger.addAndGet`; nested locks nahi, toh deadlock nahi.

::: card
@q Q&A forum mein Question aur Answer ko kaise model karoge?
@a Ek abstract `Post` base: id, author, body, createdAt, lock, votes map (voterId → Vote), score, comments, aur `applyVote`. `Question` mein title, tags, answers, accepted answer; `Answer` mein parent question. Farak sirf ek abstract method `upvoteReward(policy)` (question 3, answer 8). Comment `Post` nahi, kyunki uska vote/score contract nahi hai (LSP).
:::

::: card
@q Vote change (UP se DOWN, ya retract) ka maths ek formula mein?
@a `to = requested == from ? NONE : requested`. Phir `score += to.value − from.value` (UP +1, DOWN −1, NONE 0) aur `author += effect(to) − effect(from)`. Answer pe DOWN → UP: score +2, author −(−1) + 8 = +9. Har case ek hi formula se, koi if-else ki seedhi nahi.
:::

::: card
@q "Ek user ka ek post pe ek vote" kaise enforce karte ho?
@a Vote ko (user, post) se key karo: har post ke andar `Map<voterId, Vote>`. Naya vote purane ko replace karta hai, isliye do votes ho hi nahi sakte. DB mein yahi `PRIMARY KEY (user_id, post_id)` hai. Self-vote service mein `post.author == voter` check se reject.
:::

::: card
@q Reputation "kabhi 1 se neeche nahi" ka rule kaise implement kiya aur kyun?
@a Har user ke saare events ka raw sum (`AtomicInteger earned`, negative bhi ho sakta hai), aur floor sirf padhte waqt: `shown = max(1, 1 + earned)`. Per-event clamp mein retract free reputation deta hai (1 pe −1 clamp hua, retract pe +1 → 2) aur concurrent votes ka result order pe depend karta hai. Sum commutative hai, toh exact aur deterministic.
:::

::: card
@q Accept switch karne pe reputation kaise sahi rakhte ho?
@a Question ke lock mein: same answer → no-op; purana accepted tha toh uska award ulta (author −12, asker −1); naye ka award (+12, +1); `accepted = naya`. Asker ka net 0, toh +1 do baar nahi milta. Self-accept pe award kuch nahi. Accepted ka sach sirf `Question.accepted` mein, answer pe flag nahi.
:::

::: card
@q Reputation rules ko code mein kahan rakhoge?
@a `ReputationPolicy` record: questionUpvote, answerUpvote, downvoteToAuthor, acceptToAnswerer, acceptToAccepter, startingReputation, floor, aur privilege thresholds ka map. Service aur posts policy se poochte hain. Rule badla = config badla, code nahi. Tests alag policy inject kar sakte hain.
:::

::: card
@q Tag aur keyword search kaise implement kiya?
@a Do inverted indexes: tag → question ids, title word → question ids (`ConcurrentHashMap` + concurrent key sets). Query ke har term ka posting set lo, sabse chhote se shuru karke `retainAll` (AND), khaali hote hi ruk jao. Hits ke snapshot banao aur sort: score desc, phir createdAt desc. Tags query mein bhi normalise hote hain.
:::

::: card
@q Search results ko sort karne se pehle snapshot kyun lete ho?
@a Score concurrent votes se badal raha hai. Comparator agar live `score()` padhe toh sort ke beech same element ki value badal sakti hai, order inconsistent ho jaata hai aur TimSort "Comparison method violates its general contract" phenk sakta hai. `QuestionSummary` record mein score ek baar padho, phir sort.
:::

::: card
@q 200 log ek answer pe ek saath vote karein: score aur reputation consistent kaise?
@a `applyVote` post ke `ReentrantLock` ke andar: purana vote padho, map update, score update, author ka `AtomicInteger.addAndGet`. Same post ka koi doosra vote beech mein nahi aa sakta, toh "from" stale nahi hota aur score-delta aur rep-delta jode mein lagte hain. Author ki reputation doosre posts se bhi badalti hai, isliye atomic add (commutative). Nested locks nahi, toh deadlock nahi.
:::

::: card
@q Sirf `AtomicInteger score` aur `ConcurrentHashMap` votes kaafi kyun nahi?
@a Dono apne aap mein atomic hain, par ek vote dono ko (aur reputation ko) badalta hai. Double-click retract mein do threads `from = NONE` padh ke dono UP laga sakte hain: map mein ek vote, score +2. Invariant "score = votes ka sum, rep = effects ka sum" multi-field hai, toh lock ka scope bhi utna: poora post.
:::

::: card
@q Answers list ka order aur uska ek subtle bug?
@a Accepted answer upar, phir score desc, phir purana pehle. Bug: har answer ke liye `question.accepted()` alag se padhna; beech mein switch hua toh do answers accepted dikh sakte hain. `accepted` ek baar local variable mein padho, phir saare views banao.
:::

::: quiz
@q Answer pe alice ka DOWN vote pada hai. Ab wo UP dabati hai (policy: answer upvote +8, downvote −1). Score aur author reputation mein kya badlega?
@options
- Score +1, author +8
- Score +2, author +9
- Score +2, author +8
- Score +1, author +7
@answer 2
@explain Switch: score `UP − DOWN` = 1 − (−1) = +2. Reputation `effect(UP) − effect(DOWN)` = 8 − (−1) = +9. Purana effect ulta karna zaroori hai.
:::

::: quiz
@q Asker ne pehle A2 (carol ka) accept kiya, phir A1 (bob ka) pe switch kiya. Policy: accepted +12 answerer, +1 accepter. Switch ke baad net effect (shuru se)?
@options
- carol +12, bob +12, asker +2
- carol 0, bob +12, asker +1
- carol +12, bob 0, asker +1
- carol 0, bob +12, asker +2
@answer 2
@explain Switch = purana award ulta (carol −12, asker −1) + naya award (bob +12, asker +1). Net: carol 0, bob +12, asker +1.
:::

::: quiz
@q frank ki reputation 1 hai (start 1, earned 0). Uske question pe do downvotes (−1 each), phir ek retract, phir do upvotes (+3 each). "Raw sum, floor on read" rule se final dikhne wali reputation?
@options
- 8
- 7
- 6
- 1
@answer 3
@explain earned = −1 −1 +1 +3 +3 = 5, shown = max(1, 1 + 5) = 6. Per-event clamp karte toh 1 → 1 → 2 → 5 → 8 aata: dono downvotes clamp mein "kho" gaye, phir bhi retract ne +1 wapas de diya, toh 2 points free.
:::

::: quiz
@q Tag search `java AND linked-list` mein postings `java` = 40,000 ids aur `linked-list` = 300 ids. Sabse achha tarika?
@options
- Saare questions scan karke dono tags check karo
- `java` ka set copy karo, phir `linked-list` se `retainAll`
- `linked-list` (chhota) ka set copy karo, phir `java` se `retainAll`
- Dono sets ka union lo
@answer 3
@explain Intersection hamesha sabse chhote posting list se shuru karo: 300 ids copy, aur har id ke liye `java` set mein O(1) lookup. Union AND nahi, OR hai.
:::

::: quiz
@q Teen questions: Q1 score 3 (09:00), Q3 score 0 (09:20), Q4 score 0 (09:30). "Score desc, phir newest" order?
@options
- Q1, Q3, Q4
- Q1, Q4, Q3
- Q4, Q3, Q1
- Q3, Q4, Q1
@answer 2
@explain Pehle score: Q1 (3) upar. Q3 aur Q4 dono 0, tie pe newest pehle: Q4 (09:30), phir Q3 (09:20).
:::

::: quiz
@q `applyVote` mein votes map aur score update lock ke andar hain, par author ki reputation update lock ke **bahar** (unlock ke baad) kar di. Kya galat ho sakta hai?
@options
- Kuch nahi, `AtomicInteger` already thread-safe hai
- Deadlock
- Final sum aksar sahi aayega (add commutative hai), par vote ab ek atomic unit nahi: unlock aur rep update ke beech exception/crash hua toh score aur reputation hamesha ke liye mismatch, aur reader score naya + rep purani dekh sakta hai
- Score galat ho jaayega
@answer 3
@explain `AtomicInteger` sirf apne number ko atomic rakhta hai. Invariant "score aur reputation dono votes ke effects ka sum" multi-field hai, toh vote ka poora update (map, score, rep) ek hi critical section mein rakho.
:::

::: quiz
@q Tags input `["Spring Boot", "spring-boot", " JAVA"]` normalise (trim, lowercase, spaces → `-`, dedupe) karne ke baad?
@options
- `[spring boot, spring-boot, java]`
- `[spring-boot, java]`
- `[spring-boot, spring-boot, java]`
- `InvalidInputException`
@answer 2
@explain "Spring Boot" → `spring-boot`, jo doosre tag ke barabar hai; `LinkedHashSet` duplicate hata deta hai aur order rakhta hai. " JAVA" → `java`. 2 distinct tags, 1–5 ke andar.
:::
