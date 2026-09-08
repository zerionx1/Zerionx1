import "server-only";

type Row = Record<string, unknown>;

export type Mt5BridgeHealth = {
  configured: boolean;
  gatewayReachable: boolean;
  workerReachable: boolean;
  workerExecutor: unknown;
  status: number | null;
  detail: string;
  latencyMs: number | null;
};

const record = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};

function positiveState(value: unknown) {
  if (value === true || value === 1) return true;
  if (typeof value !== "string") return false;
  return new Set(["true", "1", "ready", "healthy", "connected", "online", "running", "ok", "up"]).has(value.trim().toLowerCase());
}

function workerReady(body: Row) {
  const data = record(body.data), worker = record(body.worker), nestedWorker = record(data.worker);
  return [
    body.workerReachable, body.worker_reachable, body.workerReady, body.worker_ready, body.workerHealthy, body.worker_healthy,
    data.workerReachable, data.worker_reachable, data.workerReady, data.worker_ready, data.workerHealthy, data.worker_healthy,
    worker.reachable, worker.ready, worker.healthy, worker.connected, worker.online, worker.running, worker.status,
    nestedWorker.reachable, nestedWorker.ready, nestedWorker.healthy, nestedWorker.connected, nestedWorker.online, nestedWorker.running, nestedWorker.status,
  ].some(positiveState);
}

export async function probeMt5BridgeHealth(): Promise<Mt5BridgeHealth> {
  const base = process.env.MT5_BRIDGE_URL?.trim().replace(/\/+$/, "");
  const token = process.env.MT5_BRIDGE_TOKEN?.trim();
  if (!base || !token) {
    return { configured: false, gatewayReachable: false, workerReachable: false, workerExecutor: null, status: null, detail: "MT5 bridge URL/token is not configured", latencyMs: null };
  }

  const controller = new AbortController(), started = Date.now();
  const timer = setTimeout(() => controller.abort(), 7_000);
  try {
    const response = await fetch(`${base}/health`, {
      cache: "no-store",
      signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    });
    const latencyMs = Date.now() - started;
    const body = await response.json().catch(() => ({})) as Row;
    const data = record(body.data), worker = record(body.worker), nestedWorker = record(data.worker);
    const detail = String(body.message ?? data.message ?? worker.message ?? nestedWorker.message ?? body.status ?? data.status ?? worker.status ?? nestedWorker.status ?? "");
    return {
      configured: true,
      gatewayReachable: response.ok,
      workerReachable: response.ok && workerReady(body),
      workerExecutor: body.workerExecutor ?? body.worker_executor ?? data.workerExecutor ?? data.worker_executor ?? worker.executor ?? nestedWorker.executor ?? null,
      status: response.status,
      detail,
      latencyMs,
    };
  } catch (error) {
    return {
      configured: true,
      gatewayReachable: false,
      workerReachable: false,
      workerExecutor: null,
      status: null,
      detail: error instanceof Error ? error.message : "MT5 bridge health request failed",
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}
