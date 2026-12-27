import { currentUser, select, update } from "@/lib/supabase/rest";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { getConnectedCoinDcxCredentials } from "@/lib/brokers/coindcx-client";
import { verifyCoinDcxCredentials } from "@/lib/brokers/coindcx-core";
import { mt5BridgeClient, Mt5BridgeError } from "@/lib/brokers/mt5-bridge-client";
import { openBrokerSecret } from "@/lib/brokers/token-vault";
import { verifyStagedMt5Connection } from "@/lib/brokers/mt5-connection-service";
import type { Mt5UserCredentials } from "@/lib/brokers/connection-store";
import { ok } from "@/lib/security/api-response";

type Row = Record<string, unknown>;
function authLike(message: string) { return /401|403|auth|token|unauthor|expired|credential|login failed|invalid account/i.test(message); }
async function mark(userId: string, key: string, status: string, row: Row, detail: Record<string, unknown>) {
  const metadata = (row.metadata ?? {}) as Row;
  if(!row.id||!row.updated_at)return;
  await update("broker_connections", `owner_id=eq.${userId}&broker_key=eq.${key}&id=eq.${row.id}&updated_at=eq.${encodeURIComponent(String(row.updated_at))}`, { status, metadata: { ...metadata, health: detail, health_checked_at: new Date().toISOString() }, updated_at: new Date().toISOString() }).catch(() => {});
}

export async function GET() {
  const user = await currentUser();
  const rows = await select("broker_connections", `owner_id=eq.${user.id}&order=updated_at.desc`);
  const byKey = new Map([...rows].reverse().map(r => [String(r.broker_key), r]));
  const out: Record<string, unknown> = {};

  const up = byKey.get("upstox");
  if (!up) out.upstox = { state: "disconnected", healthy: false, reconnectRequired: false };
  else if (String(up.status) !== "connected") out.upstox = { state: String(up.status), healthy: false, reconnectRequired: String(up.status) === "degraded" };
  else try {
    const profile = await upstoxClient.profile() as { data?: Row };
    out.upstox = { state: "connected", healthy: true, reconnectRequired: false, account: { userId: profile.data?.user_id ?? null, userName: profile.data?.user_name ?? null } };
    await mark(user.id, "upstox", "connected", up, { healthy: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upstox health failed", reauth = authLike(message);
    if (reauth) await mark(user.id, "upstox", "degraded", up, { healthy: false, error: "Reconnect required", reconnectRequired: true });
    out.upstox = { state: reauth ? "auth-required" : "degraded", healthy: false, reconnectRequired: reauth, error: reauth?"Reconnect your account":"Connection temporarily unavailable" };
  }

  const coin = byKey.get("coindcx");
  if (!coin) out.coindcx = { state: "disconnected", healthy: false, reconnectRequired: false };
  else if (String(coin.status) !== "connected") out.coindcx = { state: String(coin.status), healthy: false, reconnectRequired: String(coin.status) === "degraded" };
  else try {
    const credentials = await getConnectedCoinDcxCredentials();
    await verifyCoinDcxCredentials(credentials);
    out.coindcx = { state: "connected", healthy: true, reconnectRequired: false };
    await mark(user.id, "coindcx", "connected", coin, { healthy: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "CoinDCX health failed", reauth = authLike(message);
    if (reauth) await mark(user.id, "coindcx", "degraded", coin, { healthy: false, error: "Reconnect required", reconnectRequired: true });
    out.coindcx = { state: reauth ? "auth-required" : "degraded", healthy: false, reconnectRequired: reauth, error: reauth?"Reconnect your account":"Connection temporarily unavailable" };
  }

  const mt = byKey.get("exness-mt5");
  if (!mt) out["exness-mt5"] = { state: "disconnected", healthy: false, reconnectRequired: false };
  else if (String(mt.status) === "authorizing") {
    try {
      const result = await verifyStagedMt5Connection(user.id);
      out["exness-mt5"] = { state:result.state, healthy: result.state === "connected", reconnectRequired: result.state === "missing-credentials" };
    } catch {
      out["exness-mt5"] = { state: "auth-required", healthy: false, reconnectRequired: true, error: "Account verification unavailable" };
    }
  } else if (String(mt.status) !== "connected") out["exness-mt5"] = { state: String(mt.status), healthy: false, reconnectRequired: String(mt.status) === "degraded" };
  else try {
    const metadata = (mt.metadata ?? {}) as Row;
    const sealed = String(metadata.token_envelope ?? "");
    if (!sealed) throw new Error("MT5 encrypted credentials are missing");
    const credentials = openBrokerSecret<Mt5UserCredentials>(sealed);
    const account = await mt5BridgeClient.account(credentials) as Row;
    out["exness-mt5"] = { state: "connected", healthy: true, reconnectRequired: false, environment: credentials.environment, account: { login: account.login ?? credentials.login, server: account.server ?? credentials.server, equity: account.equity ?? null, balance: account.balance ?? null } };
    await mark(user.id, "exness-mt5", "connected", mt, { healthy: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "MT5 health failed";
    const transient = error instanceof Mt5BridgeError && [502, 503, 504].includes(error.status);
    const reauth = !transient && authLike(message);
    if (reauth) await mark(user.id, "exness-mt5", "degraded", mt, { healthy: false, error: "Reconnect required", reconnectRequired: true });
    out["exness-mt5"] = { state: transient ? "temporarily-unavailable" : reauth ? "auth-required" : "degraded", healthy: false, reconnectRequired: reauth, error: reauth?"Reconnect your account":"Connection temporarily unavailable" };
  }

  return ok({ checkedAt: new Date().toISOString(), brokers: out });
}
