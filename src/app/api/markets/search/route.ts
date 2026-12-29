import {unstable_cache} from "next/cache";
import {measured} from "@/lib/observability/route-metrics";
import {publicSymbols} from "@/lib/market-data/public-catalog";
import { NextRequest } from "next/server";
import { getCoinDcxFuturesActiveInstruments, getCoinDcxMarketDetails } from "@/lib/brokers/coindcx-core";
import { getConnectedMt5Credentials } from "@/lib/brokers/connection-store";
import {scannerMt5} from "@/lib/market-data/candle-service";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { sanitizedUpstoxError } from "@/lib/brokers/upstox-errors";
import { searchMarketCatalog } from "@/lib/market/market-catalog";
import { isIndianMarket } from "@/lib/market-data/providers/upstox/instrument-map";
import { markIndianStaticUnavailable } from "@/lib/market-data/providers/upstox/provider-availability";
import { searchUpstoxIndianInstruments } from "@/lib/market-data/providers/upstox/instrument-resolver";
import { getServerSession } from "@/lib/supabase/server-auth";
import { belongsToWorkspace } from "@/lib/market/workspace-search";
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

async function crypto(query:string){return publicSymbols(query,()=>loadCrypto(query))}
// Shared across server instances. Only public instrument metadata goes into the Data Cache.
// Never use this cache for quotes, credentials, fills or order eligibility.
const spotCatalog = unstable_cache(async () => {
 const rows=(await getCoinDcxMarketDetails()).map(({pair,coindcx_name,base_currency_short_name,target_currency_short_name})=>({pair,coindcx_name,base_currency_short_name,target_currency_short_name}));
 if(!rows.length)throw Error("Empty spot catalog");
 return rows;
},["spot-instruments-v1"],{revalidate:60});
const futuresCatalog = unstable_cache(async () => {
 const rows=await getCoinDcxFuturesActiveInstruments();
 if(!Array.isArray(rows)||!rows.length)throw Error("Empty futures catalog");
 return rows;
},["futures-instruments-v1"],{revalidate:60});
async function loadCrypto(query: string) {
  const [spot,futures]=await Promise.all([spotCatalog().catch(()=>[]),futuresCatalog().catch(()=>[])]);
  const normalized = query.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const out: MarketInstrument[] = [];
  try {
    for (const row of spot) {
      const pair = String(row.pair ?? ""), code = String(row.coindcx_name ?? ""), base = String(row.base_currency_short_name ?? ""), quote = String(row.target_currency_short_name ?? ""), symbol = /^B-[A-Z0-9]+_[A-Z0-9]+$/i.test(pair)?pair.slice(2).replace("_","/"):base && quote ? `${quote}/${base}` : code.replace("_", "/");
      if (!`${pair}${code}${base}${quote}${symbol}`.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(normalized)) continue;
      out.push({ id: `coindcx:${pair || code}`, symbol, displayName: `${symbol} · Spot`, market: "crypto", exchange: "COINDCX", currency: symbol.split("/")[1] || base || "USDT", tickSize: 1e-8, lotSize: 1e-8, enabled: true, providerRequired: true });
    }
  } catch {}
  try {
    for (const pair of futures) {
      if (!pair.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(normalized)) continue;
      const symbol = pair.replace(/^B-/i, "").replace("_", "/");
      out.push({ id: `coindcx-futures:${pair}`, symbol, displayName: `${symbol} · Perpetual`, market: "crypto", exchange: "COINDCX-FUTURES", currency: "USDT", tickSize: 1e-8, lotSize: 1e-6, enabled: true, providerRequired: true });
    }
  } catch {}
  return uniq(out).slice(0, 100);
}

async function forex(query: string) {
  try {
    const credentials = await getConnectedMt5Credentials().catch(()=>scannerMt5());
    if(!credentials)return [];
    const body = await mt5BridgeClient.marketSymbols(credentials, query) as { symbols?: Record<string, unknown>[] };
    return (body.symbols ?? []).map((row) => ({
      id: `forex:${String(row.name ?? "")}`, symbol: String(row.name ?? ""), displayName: String(row.description ?? row.name ?? ""),
      market: "forex" as const, exchange: "MT5", currency: String(row.currency_profit ?? ""), tickSize: Number(row.point ?? 1e-5),
      lotSize: Number(row.volume_min ?? 0.01), enabled: true, providerRequired: true,
      searchableText: [row.name, row.description, row.path].filter(Boolean).join(" "),
    })).filter((row) => row.symbol).slice(0, 100);
  } catch { return []; }
}

async function handleGET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q") ?? "";
  if(query.length>100)return fail("QUERY","Shorten the symbol search.",400);
  const market = request.nextUrl.searchParams.get("market") as MarketKind | null;
  const workspace = request.nextUrl.searchParams.get("workspace");
  if (workspace === "forex") {
    if (!(await getServerSession())) return fail("AUTH_REQUIRED","Sign in to access MT5.",401);
    if (!query.trim()) return ok([]);
    const rows=await forex(query.replace(/[\s/]/g,""));
    return rows.length ? ok(rows) : fail("FOREX_UNAVAILABLE","No matching MT5 symbol. Check your Exness connection and server in Brokers.",503);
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

export const GET=measured("markets/search.get",handleGET);
