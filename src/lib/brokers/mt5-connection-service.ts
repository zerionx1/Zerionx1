import "server-only";

import type { Mt5UserCredentials } from "@/lib/brokers/connection-store";
import { mt5BridgeClient, mt5BridgeConfigured, Mt5BridgeError } from "@/lib/brokers/mt5-bridge-client";
import { openBrokerSecret, sealBrokerSecret } from "@/lib/brokers/token-vault";
import { insert, select, update } from "@/lib/supabase/rest";

type Row = Record<string, unknown>;

async function bridgeHealth() {
  const base = process.env.MT5_BRIDGE_URL?.trim().replace(/\/+$/, "");
  const token = process.env.MT5_BRIDGE_TOKEN?.trim();
  if (!base || !token) return { configured: false, gatewayReachable: false, workerReachable: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7_000);
  try {
    const response = await fetch(`${base}/health`, {
      cache: "no-store",
      signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    });
    const body = await response.json().catch(() => ({})) as Row;
    return {
      configured: true,
      gatewayReachable: response.ok,
      workerReachable: response.ok && body.workerReachable === true,
      workerExecutor: body.workerExecutor ?? null,
      status: response.status,
    };
  } catch {
    return { configured: true, gatewayReachable: false, workerReachable: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function stageMt5Connection(userId: string, credentials: Mt5UserCredentials) {
  if (!mt5BridgeConfigured()) throw new Error("MT5_BRIDGE_URL, MT5_BRIDGE_TOKEN and BROKER_TOKEN_ENCRYPTION_KEY are required.");
  const existing = (await select("broker_connections", `owner_id=eq.${userId}&broker_key=eq.exness-mt5&limit=1`))[0];
  const metadata = {
    provider: "exness-mt5",
    auth_mode: "user-mt5-credentials",
    token_envelope: sealBrokerSecret(credentials),
    environment: credentials.environment,
    connection_requested_at: new Date().toISOString(),
    last_error: null,
  };
  if (existing) {
    await update("broker_connections", `id=eq.${String(existing.id)}&owner_id=eq.${userId}`, {
      status: "authorizing",
      metadata,
      updated_at: new Date().toISOString(),
    });
    return String(existing.id);
  }
  const rows = await insert<Record<string, unknown>>("broker_connections", {
    owner_id: userId,
    broker_key: "exness-mt5",
    display_name: "Exness MT5",
    status: "authorizing",
    metadata,
  });
  if (!rows[0]?.id) throw new Error("Unable to save MT5 connection request");
  return String(rows[0].id);
}

export async function verifyStagedMt5Connection(userId: string) {
  const row = (await select("broker_connections", `owner_id=eq.${userId}&broker_key=eq.exness-mt5&order=updated_at.desc&limit=1`))[0];
  if (!row) return { state: "missing" as const, message: "No MT5 connection request found." };
  if (String(row.status) === "connected") return { state: "connected" as const, connectionId: String(row.id) };
  const metadata = (row.metadata ?? {}) as Row;
  const sealed = String(metadata.token_envelope ?? "");
  if (!sealed) return { state: "missing-credentials" as const, message: "MT5 credentials are not stored. Re-enter the account details." };
  const credentials = openBrokerSecret<Mt5UserCredentials>(sealed);

  const health = await bridgeHealth();
  if (!health.gatewayReachable || !health.workerReachable) {
    await update("broker_connections", `id=eq.${String(row.id)}&owner_id=eq.${userId}`, {
      status: "authorizing",
      metadata: { ...metadata, last_health: health, last_error: "MT5 bridge/worker is warming or unavailable" },
      updated_at: new Date().toISOString(),
    }).catch(() => {});
    return { state: "pending" as const, connectionId: String(row.id), health, message: "MT5 account request is saved. Gateway/worker is not ready yet; verification can retry without re-entering credentials." };
  }

  try {
    const verified = await mt5BridgeClient.verify(credentials);
    await update("broker_connections", `id=eq.${String(row.id)}&owner_id=eq.${userId}`, {
      status: "connected",
      metadata: {
        ...metadata,
        verified_at: new Date().toISOString(),
        account_info_present: true,
        verification: verified,
        last_health: health,
        last_error: null,
      },
      updated_at: new Date().toISOString(),
    });
    return { state: "connected" as const, connectionId: String(row.id), verified, health };
  } catch (error) {
    const transient = error instanceof Mt5BridgeError && [502, 503, 504].includes(error.status);
    if (transient) {
      await update("broker_connections", `id=eq.${String(row.id)}&owner_id=eq.${userId}`, {
        status: "authorizing",
        metadata: { ...metadata, last_health: health, last_error: error.message },
        updated_at: new Date().toISOString(),
      }).catch(() => {});
      return { state: "pending" as const, connectionId: String(row.id), health, message: error.message };
    }
    // Authentication/credential failures should not keep a reusable secret envelope.
    await update("broker_connections", `id=eq.${String(row.id)}&owner_id=eq.${userId}`, {
      status: "disconnected",
      metadata: {
        provider: "exness-mt5",
        auth_mode: "user-mt5-credentials",
        environment: metadata.environment ?? "demo",
        verification_failed_at: new Date().toISOString(),
        last_error: error instanceof Error ? error.message : "MT5 verification failed",
      },
      updated_at: new Date().toISOString(),
    }).catch(() => {});
    throw error;
  }
}
