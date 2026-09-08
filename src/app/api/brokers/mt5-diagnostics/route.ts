import { probeMt5BridgeHealth } from "@/lib/brokers/mt5-health";
import { currentUser, select } from "@/lib/supabase/rest";
import { ok } from "@/lib/security/api-response";

export async function GET() {
  const user = await currentUser();
  const encryption = Boolean(process.env.BROKER_TOKEN_ENCRYPTION_KEY?.trim());
  const saved = (await select("broker_connections", `owner_id=eq.${user.id}&broker_key=eq.exness-mt5&order=updated_at.desc&limit=1`).catch(() => []))[0];
  const bridge = await probeMt5BridgeHealth();
  return ok({
    checkedAt: new Date().toISOString(),
    configuration: {
      bridgeUrl: Boolean(process.env.MT5_BRIDGE_URL?.trim()),
      bridgeToken: Boolean(process.env.MT5_BRIDGE_TOKEN?.trim()),
      encryptionKey: encryption,
    },
    bridge,
    savedConnection: saved ? { exists: true, status: String(saved.status ?? "unknown"), updatedAt: saved.updated_at ?? null } : { exists: false, status: "missing", updatedAt: null },
    nextAction: !bridge.configured ? "Configure MT5_BRIDGE_URL and MT5_BRIDGE_TOKEN on the deployed Next.js service."
      : !encryption ? "Configure BROKER_TOKEN_ENCRYPTION_KEY before storing or verifying MT5 credentials."
      : !bridge.gatewayReachable ? "MT5 gateway is not reachable. Check the deployed gateway service, token and /health endpoint."
      : !bridge.workerReachable ? "Gateway is reachable, but worker readiness is not confirmed. Check the Windows/Wine MT5 worker process and gateway logs."
      : saved?.status === "connected" ? "Bridge, worker and saved account link look ready. Use Verify all to refresh provider health."
      : "Bridge and worker are reachable. Retry saved account verification.",
  });
}
