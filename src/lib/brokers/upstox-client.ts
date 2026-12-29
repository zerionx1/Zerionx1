import "server-only";

import { getConnectedBrokerConnection } from "@/lib/brokers/connection-store";
import { UpstoxApiError, upstoxCategoryFor } from "@/lib/brokers/upstox-errors";
import { normalizeUpstoxSearchFilters, upstoxMarketCredentialPolicy } from "@/lib/brokers/upstox-policy";

export function algoHeaders():Record<string,string>{
  const name=process.env.UPSTOX_ALGO_NAME?.trim();
  return name?{"X-Algo-Name":name}:{};
}
const API_V2 = "https://api.upstox.com/v2";
const API_V3 = "https://api.upstox.com/v3";
const API_HFT_V3 = "https://api-hft.upstox.com/v3";

type TokenScope = "account" | "market";

function accessTokenFrom(payload: Record<string, unknown>) {
  const token = payload.access_token;
  if (typeof token !== "string" || !token) {
    throw new UpstoxApiError("Upstox trading OAuth access token is missing", 401, "UPSTOX_OAUTH_TOKEN_MISSING", "AUTH");
  }
  return token;
}

export function upstoxMarketCredentialStatus() {
  return upstoxMarketCredentialPolicy(process.env);
}

async function tokenFor(scope: TokenScope) {
  if (scope === "market") {
    const analytics = process.env.UPSTOX_ANALYTICS_TOKEN?.trim();
    if (analytics) return analytics;
    if (process.env.UPSTOX_ALLOW_OAUTH_MARKET_FALLBACK !== "true") {
      throw new UpstoxApiError(
        "UPSTOX_ANALYTICS_TOKEN is required for shared Zerion NSE market data",
        503,
        "UPSTOX_ANALYTICS_TOKEN_MISSING",
        "TOKEN",
      );
    }
  }
  const { token } = await getConnectedBrokerConnection("upstox");
  return accessTokenFrom(token);
}

function providerError(json: unknown, status: number, fallbackCategory: Parameters<typeof upstoxCategoryFor>[2]) {
  const body = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const errors = Array.isArray(body.errors) ? body.errors as Array<Record<string, unknown>> : [];
  const first = errors[0] ?? {};
  const code = String(first.errorCode ?? first.error_code ?? first.code ?? body.errorCode ?? body.error_code ?? `HTTP_${status}`);
  const message = String(first.message ?? body.message ?? `Upstox request failed (${status})`);
  return new UpstoxApiError(message, status, code, upstoxCategoryFor(status, code, fallbackCategory));
}

async function upstoxFetch(
  base: string,
  path: string,
  init: RequestInit | undefined,
  scope: TokenScope,
  category: Parameters<typeof upstoxCategoryFor>[2],
) {
  const accessToken = await tokenFor(scope);
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      signal:init?.signal??AbortSignal.timeout(init?.method==="POST"?25000:12000),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(scope==="account"&&path.startsWith("/order/")&&init?.method==="POST"?algoHeaders():{}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch (error) {
    throw new UpstoxApiError(error instanceof Error ? error.message : "Upstox network request failed", 503, "UPSTOX_NETWORK_ERROR", category);
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) throw providerError(json, response.status, category);
  return json;
}

const accountV2Get = (path: string) => upstoxFetch(API_V2, path, undefined, "account", "AUTH");
const accountV3Get = (path: string, headers?: HeadersInit) => upstoxFetch(API_V3, path, { headers }, "account", "AUTH");
const marketV2Get = (path: string, category: Parameters<typeof upstoxCategoryFor>[2]) => upstoxFetch(API_V2, path, undefined, "market", category);
const marketV3Get = (path: string, category: Parameters<typeof upstoxCategoryFor>[2], headers?: HeadersInit) => upstoxFetch(API_V3, path, { headers }, "market", category);

export const upstoxClient = {
  indexSession: () => upstoxFetch(API_V2,"/market/status/NSE",{signal:AbortSignal.timeout(3500)},"market","QUOTE"),
  profile: () => accountV2Get("/user/profile"),
  funds: () => accountV3Get("/user/get-funds-and-margin", { "Api-Version": "3.0" }),
  positions: () => accountV2Get("/portfolio/short-term-positions"),
  holdings: () => accountV2Get("/portfolio/long-term-holdings"),
  orders: () => accountV2Get("/order/retrieve-all"),
  trades: () => accountV2Get("/order/trades/get-trades-for-day"),

  instrumentSearch: (query: string, filters = "") =>
    marketV2Get(`/instruments/search?query=${encodeURIComponent(query)}&${normalizeUpstoxSearchFilters(filters)}`, "SEARCH"),

  fullQuote: (instrumentKey: string) =>
    marketV2Get(`/market-quote/quotes?instrument_key=${encodeURIComponent(instrumentKey)}`, "QUOTE"),

  fullQuotes: (instrumentKeys: string[]) =>
    marketV2Get(`/market-quote/quotes?instrument_key=${encodeURIComponent([...new Set(instrumentKeys.map((value) => value.trim()).filter(Boolean))].join(","))}`, "QUOTE"),

  gttOrders: () => accountV3Get("/order/gtt"),

  optionContracts: (instrumentKey: string, expiry?: string) =>
    marketV2Get(`/option/contract?instrument_key=${encodeURIComponent(instrumentKey)}${expiry ? `&expiry_date=${encodeURIComponent(expiry)}` : ""}`, "OPTIONS"),

  optionChain: (instrumentKey: string, expiry: string) =>
    marketV2Get(`/option/chain?instrument_key=${encodeURIComponent(instrumentKey)}&expiry_date=${encodeURIComponent(expiry)}`, "OPTIONS"),

  historicalV3: (
    instrumentKey: string,
    unit: "minutes" | "hours" | "days" | "weeks" | "months",
    interval: number,
    toDate: string,
    fromDate?: string,
  ) => marketV3Get(`/historical-candle/${encodeURIComponent(instrumentKey)}/${unit}/${interval}/${toDate}${fromDate ? `/${fromDate}` : ""}`, "CANDLES"),

  intradayV3: (
    instrumentKey: string,
    unit: "minutes" | "hours" | "days",
    interval: number,
  ) => marketV3Get(`/historical-candle/intraday/${encodeURIComponent(instrumentKey)}/${unit}/${interval}`, "CANDLES"),

  exitAllPositions: (segment?: string) =>
    upstoxFetch(API_V2, `/order/positions/exit${segment ? `?segment=${encodeURIComponent(segment)}` : ""}`, { method: "POST" }, "account", "AUTH"),

  squareOffPositionV3: ({ instrumentToken, quantity, product }: { instrumentToken: string; quantity: number; product: string }) => {
    const signedQuantity = Math.trunc(quantity);
    if (!instrumentToken || !signedQuantity) throw new Error("Upstox square-off requires instrument token and non-zero quantity");
    return upstoxFetch(
      API_HFT_V3,
      "/order/place",
      {
        method: "POST",
        body: JSON.stringify({
          quantity: Math.abs(signedQuantity), product: product || "I", validity: "DAY", price: 0,
          tag: "zerion-chart-exit", instrument_token: instrumentToken, order_type: "MARKET",
          transaction_type: signedQuantity > 0 ? "SELL" : "BUY", disclosed_quantity: 0,
          trigger_price: 0, is_amo: false, slice: true, market_protection: -1,
        }),
      },
      "account",
      "AUTH",
    );
  },
};

export async function getUpstoxAccessTokenForUplink() {
  const { token } = await getConnectedBrokerConnection("upstox");
  return accessTokenFrom(token);
}
