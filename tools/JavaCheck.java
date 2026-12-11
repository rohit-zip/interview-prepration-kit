import javax.tools.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;

/**
 * Compiles every sub-directory of the given root as an independent compilation unit set.
 * Each sub-directory may contain an "opts.txt" with extra javac options (one per line).
 * Prints one line per sub-directory: "OK <dir>" or "FAIL <dir>" followed by indented diagnostics.
 * If a sub-directory also has "stdin.txt", its class Main is run with that file as System.in; stdout goes to
 * "actual.txt" in the same sub-directory and a line "RUNOK <dir>" or "RUNFAIL <dir>" (plus the error) is printed.
 * Run: java tools/JavaCheck.java <root>
 */
public class JavaCheck {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args[0]);
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        List<Path> dirs;
        try (Stream<Path> s = Files.list(root)) {
            dirs = s.filter(Files::isDirectory).sorted().collect(Collectors.toList());
        }
        Path out = Files.createTempDirectory("javacheck-out");
        for (Path dir : dirs) {
            List<File> files;
            try (Stream<Path> s = Files.list(dir)) {
                files = s.filter(p -> p.toString().endsWith(".java")).map(Path::toFile).collect(Collectors.toList());
            }
            List<String> options = new ArrayList<>(List.of("-d", out.resolve(dir.getFileName()).toString(), "-proc:none", "-Xlint:none", "-nowarn"));
            Path opts = dir.resolve("opts.txt");
            if (Files.exists(opts)) {
                for (String line : Files.readAllLines(opts)) {
                    if (!line.isBlank()) options.add(line.trim());
                }
            }
            DiagnosticCollector<JavaFileObject> diags = new DiagnosticCollector<>();
            try (StandardJavaFileManager fm = compiler.getStandardFileManager(diags, Locale.ENGLISH, StandardCharsets.UTF_8)) {
                Iterable<? extends JavaFileObject> units = fm.getJavaFileObjectsFromFiles(files);
                boolean ok = compiler.getTask(null, fm, diags, options, null, units).call();
                StringBuilder sb = new StringBuilder();
                for (Diagnostic<? extends JavaFileObject> d : diags.getDiagnostics()) {
                    if (d.getKind() != Diagnostic.Kind.ERROR) continue;
                    String src = d.getSource() == null ? "?" : Paths.get(d.getSource().toUri()).getFileName().toString();
                    sb.append("    ").append(src).append(":").append(d.getLineNumber()).append(": ")
                      .append(d.getMessage(Locale.ENGLISH).replace('\n', ' ')).append('\n');
                }
                System.out.println((ok ? "OK " : "FAIL ") + dir.getFileName());
                if (!ok) System.out.print(sb);
                Path stdin = dir.resolve("stdin.txt");
                if (ok && Files.exists(stdin)) run(dir, out.resolve(dir.getFileName()), Files.readAllBytes(stdin));
            }
        }
    }

    static void run(Path dir, Path classes, byte[] input) throws Exception {
        PrintStream realOut = System.out;
        InputStream realIn = System.in;
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        Throwable[] failure = new Throwable[1];
        try (java.net.URLClassLoader cl = new java.net.URLClassLoader(new java.net.URL[]{classes.toUri().toURL()}, ClassLoader.getPlatformClassLoader())) {
            java.lang.reflect.Method main = cl.loadClass("Main").getMethod("main", String[].class);
            main.setAccessible(true);
            Thread t = new Thread(() -> {
                try { main.invoke(null, (Object) new String[0]); }
                catch (java.lang.reflect.InvocationTargetException e) { failure[0] = e.getCause(); }
                catch (Throwable e) { failure[0] = e; }
            });
            t.setDaemon(true);
            System.setIn(new ByteArrayInputStream(input));
            System.setOut(new PrintStream(buf, true, StandardCharsets.UTF_8));
            t.start();
            t.join(10_000);
            System.out.flush();
            System.setOut(realOut);
            System.setIn(realIn);
            if (t.isAlive()) failure[0] = new RuntimeException("timed out after 10 s (infinite loop?)");
        } catch (Throwable e) {
            System.setOut(realOut);
            System.setIn(realIn);
            failure[0] = e;
        }
        Files.write(dir.resolve("actual.txt"), buf.toByteArray());
        System.out.println((failure[0] == null ? "RUNOK " : "RUNFAIL ") + dir.getFileName());
        if (failure[0] != null) System.out.println("    " + failure[0]);
    }
}
