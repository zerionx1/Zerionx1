import "server-only";
import type { ZerionAgentId } from "./registry";

export type PowerXRequest = {
  agent: ZerionAgentId;
  task: string;
  context: unknown;
};

let circuitOpenUntil = 0;
let lastFailure = "";

function configuredTimeout() {
  const value = Number(process.env.ZERION_POWERX_TIMEOUT_MS ?? 2500);
  return Number.isFinite(value) ? Math.max(750, Math.min(10_000, value)) : 2500;
}
function cooldownMs() {
  const value = Number(process.env.ZERION_POWERX_FAILURE_COOLDOWN_MS ?? 60_000);
  return Number.isFinite(value) ? Math.max(10_000, Math.min(15 * 60_000, value)) : 60_000;
}
function failClosed(reason: string) {
  lastFailure = reason;
  circuitOpenUntil = Date.now() + cooldownMs();
}

/**
 * PowerX is optional enrichment. The deterministic Zerion scanner is always the
 * primary source of candidates, so a suspended/unreachable AI host must never
 * stop market scanning or execution wiring.
 */
export async function callPowerX(input: PowerXRequest) {
  const base = process.env.POWERX_API_BASE_URL ?? process.env.POWERX_BASE_URL;
  const token = process.env.POWERX_API_TOKEN ?? process.env.POWERX_API_KEY;
  if (!base) return null;
  if (Date.now() < circuitOpenUntil) return null;

  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/v1/zerion/agent`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(configuredTimeout()),
    });
    if (!response.ok) {
      failClosed(`HTTP ${response.status}`);
      return null;
    }
    const body = await response.json().catch(() => null);
    circuitOpenUntil = 0;
    lastFailure = "";
    return body;
  } catch (error) {
    failClosed(error instanceof Error ? error.message : "PowerX unavailable");
    return null;
  }
}

export function powerXOptionalHealth() {
  return {
    configured: Boolean(process.env.POWERX_API_BASE_URL ?? process.env.POWERX_BASE_URL),
    circuitOpen: Date.now() < circuitOpenUntil,
    retryAfterMs: Math.max(0, circuitOpenUntil - Date.now()),
    lastFailure: lastFailure || null,
  };
}
