import { getTracer } from "next/dist/server/lib/trace/tracer";
import { log } from "./logger";

const timings = new Map<string, number[]>();
export function recordTiming(name: string, ms: number) {
  const samples = timings.get(name) ?? [];
  samples.push(ms);
  if (samples.length > 200) samples.shift();
  timings.set(name, samples);
  return {
    count: samples.length,
    p95ms: [...samples].sort((a, b) => a - b)[
      Math.ceil(samples.length * 0.95) - 1
    ],
  };
}
// Annotate the active Next.js OpenTelemetry span. Log route names, never URLs or request content.
export function measured<A extends unknown[], R extends Response>(
  name: string,
  handler: (...args: A) => Promise<R>,
) {
  return async (...args: A) => {
    const started = performance.now(),
      span = getTracer().getActiveScopeSpan();
    const traceId = span?.spanContext().traceId;
    let status = 500;
    try {
      const response = await handler(...args);
      status = response.status;
      response.headers.set(
        "Server-Timing",
        "app;dur=" + Math.round(performance.now() - started),
      );
      return response;
    } finally {
      const durationMs = Math.round(performance.now() - started);
      const summary = recordTiming(name, durationMs);
      span?.setAttributes({
        "zerion.route": name,
        "zerion.duration_ms": durationMs,
        "zerion.p95_ms": summary.p95ms ?? 0,
      });
      log(status >= 500 ? "error" : "info", "route.complete", {
        name,
        traceId,
        status,
        durationMs,
        ...summary,
      });
    }
  };
}
