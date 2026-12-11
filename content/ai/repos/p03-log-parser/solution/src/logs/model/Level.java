package logs.model;

/** Log levels, least to most severe. */
public enum Level {
    DEBUG, INFO, WARN, ERROR;

    /** True if this level is as severe as min or more (WARN.isAtLeast(INFO) is true). */
    public boolean isAtLeast(Level min) {
        return compareTo(min) >= 0;
    }
}
