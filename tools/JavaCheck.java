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
            }
        }
    }
}
