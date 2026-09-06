import { getConnectedBrokerConnection } from "@/lib/brokers/connection-store";
import { upstoxClient, upstoxMarketCredentialStatus } from "@/lib/brokers/upstox-client";
import { sanitizedUpstoxError } from "@/lib/brokers/upstox-errors";
import { ok } from "@/lib/security/api-response";

const NIFTY = "NSE_INDEX|Nifty 50";
const HEALTH_CACHE_MS = 60_000;
let healthCache: { at: number; value: Record<string, unknown> } | null = null;

type Check = { status: "healthy" | "failing" | "missing" | "disconnected" | "stale"; lastSuccessAt: string | null; error?: ReturnType<typeof sanitizedUpstoxError> };

async function probe(fn: () => Promise<unknown>): Promise<Check> {
  try {
    await fn();
    return { status: "healthy", lastSuccessAt: new Date().toISOString() };
  } catch (error) {
    return { status: "failing", lastSuccessAt: null, error: sanitizedUpstoxError(error) };
  }
}

export async function GET() {
  if (healthCache && Date.now() - healthCache.at < HEALTH_CACHE_MS) return ok(healthCache.value);
  const credential = upstoxMarketCredentialStatus();
  let tradingOAuth: Check = { status: "disconnected", lastSuccessAt: null };
  try {
    await getConnectedBrokerConnection("upstox");
    tradingOAuth = await probe(() => upstoxClient.profile());
  } catch (error) {
    tradingOAuth = { status: "disconnected", lastSuccessAt: null, error: sanitizedUpstoxError(error) };
  }

  const [search, quote, candles, optionContracts] = await Promise.all([
    probe(() => upstoxClient.instrumentSearch("NIFTY 50", "page_number=1&records=1&exchanges=NSE&segments=INDEX")),
    probe(() => upstoxClient.fullQuote(NIFTY)),
    probe(() => upstoxClient.historicalV3(NIFTY, "days", 1, new Date().toISOString().slice(0, 10))),
    probe(() => upstoxClient.optionContracts(NIFTY)),
  ]);

  let optionChain: Check = { status: "failing", lastSuccessAt: null, error: { code: "NO_EXPIRY", category: "OPTIONS", message: "No provider expiry available for option-chain probe", status: 503 } };
  try {
    const contracts = (await upstoxClient.optionContracts(NIFTY)) as { data?: Array<{ expiry?: string }> };
    const expiry = [...new Set((contracts.data ?? []).map((row) => String(row.expiry ?? "")).filter(Boolean))].sort()[0];
    if (expiry) optionChain = await probe(() => upstoxClient.optionChain(NIFTY, expiry));
  } catch (error) {
    optionChain = { status: "failing", lastSuccessAt: null, error: sanitizedUpstoxError(error) };
  }

  let realtime: Check = { status: "failing", lastSuccessAt: null, error: { code: "REALTIME_UNREACHABLE", category: "WEBSOCKET", message: "Zerion realtime gateway is unavailable", status: 503 } };
  const base = (process.env.ZERION_MARKET_DATA_BASE_URL ?? "").replace(/\/$/, "");
  if (base) {
    try {
      const response = await fetch(`${base}/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
      const body = await response.json() as { providers?: { upstox?: { lastTickAt?: string | null; lastFrameAt?: string | null; activeSockets?: number; lastError?: string | null } } };
      const state = body.providers?.upstox;
      const at = state?.lastTickAt ?? state?.lastFrameAt ?? null;
      const age = at ? Date.now() - Date.parse(at) : Number.POSITIVE_INFINITY;
      if (response.ok && Number(state?.activeSockets ?? 0) > 0 && age < 120_000) realtime = { status: "healthy", lastSuccessAt: at };
      else if (response.ok && Number(state?.activeSockets ?? 0) > 0) realtime = { status: "stale", lastSuccessAt: at, error: { code: "UPSTOX_REALTIME_STALE", category: "WEBSOCKET", message: state?.lastError ?? "Upstox realtime feed is connected but stale", status: 503 } };
      else realtime = { status: "failing", lastSuccessAt: at, error: { code: "UPSTOX_REALTIME_DOWN", category: "WEBSOCKET", message: state?.lastError ?? "Upstox realtime socket is not active", status: 503 } };
    } catch (error) {
      realtime = { status: "failing", lastSuccessAt: null, error: { code: "REALTIME_UNREACHABLE", category: "WEBSOCKET", message: error instanceof Error ? error.message : "Realtime gateway unavailable", status: 503 } };
    }
  }

  const value = {
    upstoxAppCredentials: {
      status: process.env.UPSTOX_CLIENT_ID && process.env.UPSTOX_CLIENT_SECRET ? "healthy" : "missing",
      configured: Boolean(process.env.UPSTOX_CLIENT_ID && process.env.UPSTOX_CLIENT_SECRET),
    },
    tradingOAuth,
    analyticsToken: {
      status: credential.analyticsConfigured ? "healthy" : "missing",
      configured: credential.analyticsConfigured,
      oauthFallbackAllowed: credential.oauthFallbackAllowed,
      selectedMarketCredential: credential.preferred,
    },
    instrumentSearch: search,
    quote,
    historicalCandles: candles,
    realtimeFeed: realtime,
    optionContracts,
    optionChain,
  };
  healthCache = { at: Date.now(), value };
  return ok(value);
}
