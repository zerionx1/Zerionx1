import { NextRequest } from "next/server";
import { getCoinDcxFuturesActiveInstruments, getCoinDcxMarketDetails } from "@/lib/brokers/coindcx-core";
import { getConnectedMt5Credentials } from "@/lib/brokers/connection-store";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { sanitizedUpstoxError } from "@/lib/brokers/upstox-errors";
import { searchMarketCatalog } from "@/lib/market/market-catalog";
import { isIndianMarket } from "@/lib/market-data/providers/upstox/instrument-map";
import { markIndianStaticUnavailable } from "@/lib/market-data/providers/upstox/provider-availability";
import { searchUpstoxIndianInstruments } from "@/lib/market-data/providers/upstox/instrument-resolver";
import { getServerSession } from "@/lib/supabase/server-auth";
import { ForexResearchClient } from "@/lib/market-data/providers/biquote/research-client";
import { forexResearchEnabled } from "@/lib/market-data/providers/biquote/demo-service";
import { belongsToWorkspace, matchForexCatalog } from "@/lib/market/workspace-search";
import { ok, fail } from "@/lib/security/api-response";
import type { MarketInstrument, MarketKind } from "@/types/market";

function uniq(rows: MarketInstrument[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${row.id}|${row.symbol}`.toUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function india(query: string, market?: MarketKind) {
  try {
    const rows = await searchUpstoxIndianInstruments(query, market, { records: 30, pages: 1 });
    return { rows, error: null as ReturnType<typeof sanitizedUpstoxError> | null };
  } catch (error) {
    return { rows: [] as MarketInstrument[], error: sanitizedUpstoxError(error) };
  }
}

async function crypto(query: string) {
  const normalized = query.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const out: MarketInstrument[] = [];
  try {
    for (const row of await getCoinDcxMarketDetails()) {
      const pair = String(row.pair ?? ""), code = String(row.coindcx_name ?? ""), base = String(row.base_currency_short_name ?? ""), quote = String(row.target_currency_short_name ?? ""), symbol = base && quote ? `${base}/${quote}` : code.replace("_", "/");
      if (!`${pair}${code}${base}${quote}${symbol}`.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(normalized)) continue;
      out.push({ id: `coindcx:${pair || code}`, symbol, displayName: `${symbol} · Spot`, market: "crypto", exchange: "COINDCX", currency: quote || "USDT", tickSize: 1e-8, lotSize: 1e-8, enabled: true, providerRequired: true });
    }
  } catch {}
  try {
    for (const pair of await getCoinDcxFuturesActiveInstruments()) {
      if (!pair.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(normalized)) continue;
      const symbol = pair.replace(/^B-/i, "").replace("_", "/");
      out.push({ id: `coindcx-futures:${pair}`, symbol, displayName: `${symbol} · Perpetual`, market: "crypto", exchange: "COINDCX-FUTURES", currency: "USDT", tickSize: 1e-8, lotSize: 1e-6, enabled: true, providerRequired: true });
    }
  } catch {}
  return uniq(out).slice(0, 100);
}

async function forex(query: string) {
  try {
    const credentials = await getConnectedMt5Credentials();
    const body = await mt5BridgeClient.marketSymbols(credentials, query) as { symbols?: Record<string, unknown>[] };
    return (body.symbols ?? []).map((row) => ({
      id: `forex:${String(row.name ?? "")}`, symbol: String(row.name ?? ""), displayName: String(row.description ?? row.name ?? ""),
      market: "forex" as const, exchange: "MT5", currency: String(row.currency_profit ?? ""), tickSize: Number(row.point ?? 1e-5),
      lotSize: Number(row.volume_min ?? 0.01), enabled: true, providerRequired: true,
      searchableText: [row.name, row.description, row.path].filter(Boolean).join(" "),
    })).filter((row) => row.symbol).slice(0, 100);
  } catch { return []; }
}

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q") ?? "";
  const market = request.nextUrl.searchParams.get("market") as MarketKind | null;
  const workspace = request.nextUrl.searchParams.get("workspace");
  if (workspace === "forex") {
    if (!(await getServerSession())) return fail("AUTH_REQUIRED", "Sign in to search Forex research instruments.", 401);
    if (!forexResearchEnabled()) return fail("FOREX_UNAVAILABLE", "Forex research is not enabled.", 503);
    if (!query.trim()) return ok([]);
    try {
      const rows = matchForexCatalog(await new ForexResearchClient().symbols(), query);
      return ok(rows.map(row => ({
        id: "biquote-research:" + row.symbol, symbol: row.symbol, displayName: row.description,
        market: "forex" as const, exchange: "BIQUOTE", currency: "", tickSize: 0, lotSize: 0,
        enabled: true, providerRequired: true, provider: "biquote-indicative",
      } satisfies MarketInstrument)));
    } catch {
      return fail("FOREX_UNAVAILABLE", "Forex catalogue is currently unavailable.", 503);
    }
  }
  if (workspace === "india") {
    if (!query.trim()) return ok([]);
    const result = await india(query, market && isIndianMarket(market) ? market : undefined);
    if (result.error) return fail("INDIA_UNAVAILABLE", "Indian market search is currently unavailable.", 503);
    return ok(result.rows.filter(row => belongsToWorkspace(row, "india")));
  }
  if (workspace === "crypto") {
    if (!query.trim()) return ok([]);
    return ok((await crypto(query)).filter(row => belongsToWorkspace(row, "crypto")));
  }
  const local = searchMarketCatalog(query, market ?? undefined);
  if (!query.trim()) return ok(local.map((row) => markIndianStaticUnavailable(row)).slice(0, 100));

  const wantsIndia = !market || isIndianMarket(market);
  const [indian, cryptoRows, forexRows] = await Promise.all([
    wantsIndia ? india(query, market ?? undefined) : Promise.resolve({ rows: [] as MarketInstrument[], error: null }),
    market && market !== "crypto" ? [] : crypto(query),
    market && market !== "forex" ? [] : forex(query),
  ]);

  const providerKeys = new Set(indian.rows.map((row) => `${row.market}|${row.symbol}`.toUpperCase()));
  const staticRows = local
    .filter((row) => !providerKeys.has(`${row.market}|${row.symbol}`.toUpperCase()))
    .map((row) => markIndianStaticUnavailable(row, isIndianMarket(row.market) ? indian.error ?? undefined : undefined));

  return ok(uniq([...indian.rows, ...cryptoRows, ...forexRows, ...staticRows]).slice(0, 120));
}
