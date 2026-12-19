"""One row of the per-service report."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ServiceStats:
    """error_rate_percent is 0..100."""

    service: str
    requests: int
    errors: int
    error_rate_percent: float
    p50_ms: int
    p95_ms: int

    def line(self) -> str:
        """For example: payments requests=4 errors=1 errorRate=25.0% p50=120ms p95=900ms"""
        return (
            f"{self.service} requests={self.requests} errors={self.errors} "
            f"errorRate={self.error_rate_percent:.1f}% p50={self.p50_ms}ms p95={self.p95_ms}ms"
        )
