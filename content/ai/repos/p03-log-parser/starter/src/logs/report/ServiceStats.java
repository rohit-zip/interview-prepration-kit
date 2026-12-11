package logs.report;

import java.util.Locale;

/** One row of the per-service report. errorRatePercent is 0..100. */
public record ServiceStats(String service, int requests, int errors, double errorRatePercent, int p50Ms, int p95Ms) {
    /** For example: payments requests=4 errors=1 errorRate=25.0% p50=120ms p95=900ms */
    public String line() {
        return String.format(Locale.ROOT, "%s requests=%d errors=%d errorRate=%.1f%% p50=%dms p95=%dms",
                service, requests, errors, errorRatePercent, p50Ms, p95Ms);
    }
}
