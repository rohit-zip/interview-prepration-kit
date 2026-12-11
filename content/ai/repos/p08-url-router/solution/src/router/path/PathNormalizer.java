package router.path;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Turns a raw path into its segments. "/users//42/" and "/users/42" are the same path:
 * duplicate slashes and a trailing slash are ignored, and the root is "/".
 */
public final class PathNormalizer {
    private PathNormalizer() {}

    public static List<String> segments(String rawPath) {
        Objects.requireNonNull(rawPath, "path");
        List<String> out = new ArrayList<>();
        for (String part : rawPath.split("/")) {
            if (!part.isEmpty()) out.add(part);
        }
        return out;
    }

    public static String normalize(String rawPath) {
        return "/" + String.join("/", segments(rawPath));
    }
}
