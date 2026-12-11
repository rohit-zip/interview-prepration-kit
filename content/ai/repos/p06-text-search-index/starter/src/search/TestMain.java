package search;

import search.engine.SearchEngine;
import search.index.InvertedIndex;
import search.index.Tokenizer;
import search.model.Document;
import search.model.SearchHit;
import search.support.Metrics;

import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("single_term_query_finds_documents", TestMain::singleTermQueryFindsDocuments);
        test("and_query_requires_every_term", TestMain::andQueryRequiresEveryTerm);
        test("results_ranked_by_score_then_id", TestMain::resultsRankedByScoreThenId);
        test("delete_removes_document", TestMain::deleteRemovesDocument);
        test("blank_or_unknown_query_returns_nothing", TestMain::blankOrUnknownQueryReturnsNothing);
        test("concurrent_indexing_keeps_every_document", TestMain::concurrentIndexingKeepsEveryDocument);
        // Part 1: bugs
        test("tokenizer_lowercases_and_splits_on_punctuation", TestMain::tokenizerLowercasesAndSplitsOnPunctuation);
        test("search_matches_across_case_and_punctuation", TestMain::searchMatchesAcrossCaseAndPunctuation);
        test("update_forgets_removed_words", TestMain::updateForgetsRemovedWords);
        test("update_keeps_scores_exact", TestMain::updateKeepsScoresExact);
        // Part 2: prefix search
        test("terms_with_prefix_come_from_dictionary", TestMain::termsWithPrefixComeFromDictionary);
        test("prefix_query_matches_every_expansion", TestMain::prefixQueryMatchesEveryExpansion);
        test("prefix_query_combines_with_and", TestMain::prefixQueryCombinesWithAnd);
        // Part 3: performance
        test("rare_term_query_examines_few_postings", TestMain::rareTermQueryExaminesFewPostings);
        test("and_query_starts_from_shortest_list", TestMain::andQueryStartsFromShortestList);
        test("and_query_results_unchanged", TestMain::andQueryResultsUnchanged);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(Metrics metrics, SearchEngine engine) {}

    private static Fixture fixture() {
        Metrics metrics = new Metrics();
        return new Fixture(metrics, new SearchEngine(new Tokenizer(), metrics));
    }

    /** A small engine with three documents about queues and caches. */
    private static SearchEngine notes() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(1, "kafka basics", "partitions and offsets"));
        engine.index(new Document(2, "redis guide", "sorted sets and streams"));
        engine.index(new Document(3, "kafka streams", "stateful processing with kafka streams"));
        return engine;
    }

    /** Hits as "docId:score docId:score ...", easy to compare and to read in a failure message. */
    private static String hits(List<SearchHit> hits) {
        return hits.stream().map(SearchHit::toString).collect(Collectors.joining(" "));
    }

    // ---- basics ----

    private static void singleTermQueryFindsDocuments() {
        SearchEngine engine = notes();
        assertEquals("3:2 1:1", hits(engine.search("kafka")), "hits for kafka");
        assertEquals("2:1", hits(engine.search("redis")), "hits for redis");
    }

    private static void andQueryRequiresEveryTerm() {
        SearchEngine engine = notes();
        // doc 2 has "streams" but not "kafka"; doc 1 has "kafka" but not "streams"
        assertEquals("3:4", hits(engine.search("kafka streams")), "hits for kafka streams");
        assertEquals("", hits(engine.search("kafka redis")), "hits for kafka redis");
    }

    private static void resultsRankedByScoreThenId() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(7, "cache notes", "write through"));
        engine.index(new Document(9, "cache cache", "eviction"));
        engine.index(new Document(2, "cache", "aside"));
        engine.index(new Document(5, "cache", "warming"));
        assertEquals("9:2 2:1 5:1 7:1", hits(engine.search("cache")), "ranking");
    }

    private static void deleteRemovesDocument() {
        SearchEngine engine = notes();
        assertEquals(true, engine.delete(3), "first delete");
        assertEquals("1:1", hits(engine.search("kafka")), "hits for kafka after delete");
        assertEquals("", hits(engine.search("stateful")), "a word only doc 3 had");
        assertEquals(false, engine.delete(3), "second delete");
        assertEquals(2, engine.size(), "documents left");
    }

    private static void blankOrUnknownQueryReturnsNothing() {
        SearchEngine engine = notes();
        assertEquals("", hits(engine.search("")), "empty query");
        assertEquals("", hits(engine.search("   ")), "blank query");
        assertEquals("", hits(engine.search("zookeeper")), "unknown word");
    }

    private static void concurrentIndexingKeepsEveryDocument() throws InterruptedException {
        SearchEngine engine = fixture().engine();
        Thread[] threads = new Thread[8];
        for (int t = 0; t < threads.length; t++) {
            int base = t * 200;
            threads[t] = new Thread(() -> {
                for (int i = 1; i <= 200; i++) engine.index(new Document(base + i, "shared title", "doc body"));
            });
            threads[t].start();
        }
        for (Thread t : threads) t.join();
        assertEquals(1600, engine.size(), "documents stored");
        assertEquals(1600, engine.search("shared").size(), "hits for shared");
    }

    // ---- Part 1 ----

    private static void tokenizerLowercasesAndSplitsOnPunctuation() {
        List<String> terms = new Tokenizer().tokenize("(Draft) Hello, World!  Java-21 café");
        assertEquals(List.of("draft", "hello", "world", "java", "21", "café"), terms, "terms");
    }

    private static void searchMatchesAcrossCaseAndPunctuation() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(1, "Intro to Java", "Java, Spring and JVM tuning."));
        engine.index(new Document(2, "Spring Boot tips", "Profiles; actuator. Spring!"));
        assertEquals("1:2", hits(engine.search("java")), "hits for java");
        assertEquals("2:2 1:1", hits(engine.search("SPRING")), "hits for SPRING");
        assertEquals("1:3", hits(engine.search("jvm, java")), "hits for 'jvm, java'");
    }

    private static void updateForgetsRemovedWords() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(1, "kafka notes", "kafka streams basics"));
        engine.index(new Document(1, "redis notes", "redis streams basics"));   // same id: an update
        assertEquals("", hits(engine.search("kafka")), "hits for kafka after the update");
        assertEquals("1:2", hits(engine.search("redis")), "hits for redis after the update");
    }

    private static void updateKeepsScoresExact() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(1, "kafka notes", "kafka streams basics"));
        engine.index(new Document(2, "streams", "streams everywhere"));
        engine.index(new Document(1, "redis notes", "redis streams basics"));   // same id: an update
        assertEquals("2:2 1:1", hits(engine.search("streams")), "hits for streams after the update");
        assertEquals("1:1", hits(engine.search("notes")), "hits for notes after the update");
    }

    // ---- Part 2 ----

    private static void termsWithPrefixComeFromDictionary() {
        InvertedIndex index = new InvertedIndex(new Tokenizer());
        index.add(new Document(1, "menu", "cab cafe café cafeteria caffeine cage"));
        index.add(new Document(2, "langs", "jakarta java javadoc javascript kafka"));
        assertEquals(List.of("cafe", "cafeteria", "caffeine", "café"), index.termsWithPrefix("caf"), "terms for caf");
        assertEquals(List.of("java", "javadoc", "javascript"), index.termsWithPrefix("jav"), "terms for jav");
        assertEquals(List.of(), index.termsWithPrefix("zzz"), "terms for zzz");
    }

    private static SearchEngine languages() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(1, "java basics", "classes and objects"));
        engine.index(new Document(2, "javascript", "promises and closures"));
        engine.index(new Document(3, "javadoc tips", "document java code"));
        engine.index(new Document(4, "jakarta ee", "servlets"));
        engine.index(new Document(5, "kafka streams", "topics"));
        return engine;
    }

    private static void prefixQueryMatchesEveryExpansion() {
        SearchEngine engine = languages();
        assertEquals("3:2 1:1 2:1", hits(engine.search("jav*")), "hits for jav*");
        assertEquals("3:2 1:1 2:1", hits(engine.search("JAV*")), "hits for JAV*");
        assertEquals("3:2 1:1 2:1", hits(engine.search("java*")), "hits for java* (java itself counts)");
        assertEquals("", hits(engine.search("javaz*")), "hits for javaz*");
    }

    private static void prefixQueryCombinesWithAnd() {
        SearchEngine engine = languages();
        assertEquals("3:3", hits(engine.search("jav* tips")), "hits for jav* tips");
        assertEquals("1:2", hits(engine.search("basics java*")), "hits for basics java*");
        assertEquals("4:2", hits(engine.search("ja* servlets")), "hits for ja* servlets");
    }

    // ---- Part 3 ----

    /** 5,000 ordinary log documents and 3 that also mention kafka. */
    private static Fixture bigLogs() {
        Fixture f = fixture();
        for (int i = 1; i <= 5_000; i++) f.engine().index(new Document(i, "log " + i, "request served"));
        for (int i = 5_001; i <= 5_003; i++) f.engine().index(new Document(i, "log " + i, "kafka consumer lag"));
        return f;
    }

    private static void rareTermQueryExaminesFewPostings() {
        Fixture f = bigLogs();
        f.metrics().reset();
        for (int i = 0; i < 10; i++) assertEquals("5001:1 5002:1 5003:1", hits(f.engine().search("kafka")), "hits for kafka");
        long examined = f.metrics().examined();
        if (examined > 100) throw new AssertionError("10 searches for a word in 3 documents examined " + examined + " postings/documents; expected at most 100");
    }

    private static void andQueryStartsFromShortestList() {
        Fixture f = bigLogs();
        f.metrics().reset();
        for (int i = 0; i < 10; i++) assertEquals("5001:2 5002:2 5003:2", hits(f.engine().search("log kafka")), "hits for log kafka");
        long examined = f.metrics().examined();
        if (examined > 200) throw new AssertionError("10 searches for 'log kafka' examined " + examined + " postings/documents; expected at most 200");
    }

    private static void andQueryResultsUnchanged() {
        SearchEngine engine = fixture().engine();
        engine.index(new Document(1, "alpha beta", "gamma"));
        engine.index(new Document(2, "beta", "beta gamma delta"));
        engine.index(new Document(3, "alpha", "gamma gamma"));
        engine.index(new Document(4, "alpha beta gamma", ""));
        engine.index(new Document(5, "alpha beta gamma", "delta"));
        engine.delete(5);
        assertEquals("2:3 1:2 4:2", hits(engine.search("gamma beta")), "hits for gamma beta");
        assertEquals("3:3 1:2 4:2", hits(engine.search("alpha alpha gamma")), "a repeated word counts once");
        assertEquals("", hits(engine.search("alpha omega")), "one word matches nothing");
        assertEquals("2:1", hits(engine.search("delta")), "the deleted doc must not come back");
    }

    // ---- tiny harness ----

    @FunctionalInterface
    private interface Body {
        void run() throws Exception;
    }

    private static void test(String name, Body body) {
        try {
            body.run();
            passed++;
            System.out.println("PASS " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL " + name + ": " + t);
        }
    }

    private static void assertEquals(Object expected, Object actual, String what) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(what + ": expected " + expected + " but was " + actual);
    }
}
