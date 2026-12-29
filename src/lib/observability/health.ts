import { adminRest } from "@/lib/supabase/admin-rest";
export type DependencyState = "healthy" | "degraded" | "unavailable";
export interface DependencyHealth {
  name: string;
  state: DependencyState;
  latencyMs?: number;
  detail?: string;
}
export interface PlatformHealth {
  status: DependencyState;
  checkedAt: string;
  dependencies: DependencyHealth[];
}
export function aggregateHealth(items: DependencyHealth[]): PlatformHealth {
  const status = items.some((x) => x.state === "unavailable")
    ? "unavailable"
    : items.some((x) => x.state === "degraded")
      ? "degraded"
      : "healthy";
  return { status, checkedAt: new Date().toISOString(), dependencies: items };
}

export interface FoundationHealthCheck {
  name: string;
  status: DependencyState;
  latencyMs: number;
  detail?: string;
}

let cached: { until: number; result: DependencyHealth[] } | undefined;
let pending: Promise<DependencyHealth[]> | undefined;
async function probe(): Promise<DependencyHealth[]> {
  const start = Date.now();
  try {
    const [row] = await adminRest<{ scanned_at: string; quotes: number }[]>(
      "zerion_scan_health?source=eq.scheduled&select=scanned_at,quotes&limit=1",
      { signal: AbortSignal.timeout(2500) },
    );
    const age = Date.now() - Date.parse(row?.scanned_at ?? "");
    return [
      { name: "database", state: "healthy", latencyMs: Date.now() - start },
      {
        name: "market-scan",
        state:
          age >= -5000 && age <= 180000 && Number(row?.quotes) > 0
            ? "healthy"
            : "degraded",
      },
    ];
  } catch {
    return [
      { name: "database", state: "unavailable", latencyMs: Date.now() - start },
    ];
  }
}
export async function dependencies() {
  if (!cached || cached.until < Date.now()) {
    pending ??= probe().finally(() => {
      pending = undefined;
    });
    const result = await pending;
    cached = { result, until: Date.now() + 10000 };
  }
  return [{ name: "web", state: "healthy" as const }, ...cached.result];
}
export async function getFoundationHealth(): Promise<FoundationHealthCheck[]> {
  return (await dependencies()).map((item) => ({
    name: item.name,
    status: item.state,
    latencyMs: item.latencyMs ?? 0,
    detail:
      item.name === "market-scan"
        ? "Scheduled quote acquisition"
        : "API readiness",
  }));
}
