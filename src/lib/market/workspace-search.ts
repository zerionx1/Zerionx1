import type { MarketInstrument } from "@/types/market";

export type MarketWorkspace = "india" | "forex" | "crypto";
export const marketSuggestions: Record<MarketWorkspace, readonly string[]> = {
  india: ["NIFTY 50", "BANKNIFTY", "RELIANCE", "TCS"],
  forex: ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCHF", "USDCAD", "NZDUSD"],
  crypto: ["BTC", "ETH", "SOL"],
};

export function belongsToWorkspace(row: MarketInstrument, workspace: MarketWorkspace) {
  if (workspace === "india") return row.id.startsWith("upstox:") && (row.market.startsWith("indian-") || row.market === "commodity" || row.market === "etf");
  if (workspace === "crypto") return row.market === "crypto" && (row.id.startsWith("coindcx:") || row.id.startsWith("coindcx-futures:"));
  return row.market === "forex" && row.id.startsWith("biquote-research:");
}

export function workspaceInstrumentHref(row: MarketInstrument) {
  if (row.market === "forex" && row.id.startsWith("biquote-research:")) {
    return "/dashboard/markets/forex?" + new URLSearchParams({ symbol: row.symbol, tf: "15m" });
  }
  return "/dashboard/charts?" + new URLSearchParams({ instrument: row.id, symbol: row.symbol, tf: "5m" });
}

export function matchForexCatalog<T extends { symbol: string; description: string; type: string }>(rows: readonly T[], query: string) {
  const normalized = query.trim().toUpperCase().replace(/[\s/]/g, "");
  if (!normalized) return [];
  return rows.filter(row => row.type === "Forex" &&
    (row.symbol.toUpperCase().replace(/[\s/]/g, "").includes(normalized) ||
     row.description.toUpperCase().replace(/[\s/]/g, "").includes(normalized)))
    .sort((a, b) => Number(b.symbol === normalized) - Number(a.symbol === normalized) || a.symbol.localeCompare(b.symbol))
    .slice(0, 100);
}
