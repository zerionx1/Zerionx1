import { providerQuoteTime,isRecentMarketEvent } from "@/lib/market-data/quote-time";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { getCoinDcxFuturesTrades } from "@/lib/brokers/coindcx-core";
import { getConnectedMt5Credentials } from "@/lib/brokers/connection-store";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { quoteStore } from "@/lib/market/quote-store";
import { resolveIndianInstrument } from "@/lib/market-data/providers/upstox/instrument-resolver";
import { fail, ok } from "@/lib/security/api-response";

type Row = Record<string, unknown>;
const direction = (change: number) => change > 0 ? "up" as const : change < 0 ? "down" as const : "flat" as const;

function indianId(value: string) {
  return /^(?:upstox|nse|nfo):/i.test(value) || /^NSE_(?:EQ|INDEX|FO)\|/i.test(value);
}

function upstoxQuote(payload: unknown, instrumentId: string, symbol: string) {
  const data = (payload as { data?: Record<string, Row> } | null)?.data ?? {};
  const row = Object.values(data)[0];
  if (!row) return null;
  const price = Number(row.last_price ?? row.ltp ?? 0);
  if (!(price > 0)) return null;
  const ohlc = (row.ohlc && typeof row.ohlc === "object" ? row.ohlc : {}) as Row;
  const previousClose = Number(ohlc.close ?? row.cp ?? price);
  const change = Number(row.net_change ?? price - previousClose);
  const ts=instrumentId.includes("NSE_INDEX|") ? providerQuoteTime(row.timestamp)??providerQuoteTime(row.last_trade_time) : providerQuoteTime(row.last_trade_time ?? row.timestamp);
  if(ts===null)return null;
  return {
    instrumentId, symbol, price, change,
    changePercent: previousClose ? (change / previousClose) * 100 : 0,
    open: Number(ohlc.open ?? previousClose),
    high: Number(ohlc.high ?? Math.max(price, previousClose)),
    low: Number(ohlc.low ?? Math.min(price, previousClose)),
    previousClose,
    volume: Number.isFinite(Number(row.volume)) ? Number(row.volume) : undefined,
    timestamp: new Date(ts).toISOString(), direction: direction(change), source: "provider" as const, delayed: !isRecentMarketEvent(ts),
  };
}

export async function GET(_request: Request, { params }: { params: Promise<{ instrumentId: string }> }) {
  const { instrumentId } = await params;
  const decoded = decodeURIComponent(instrumentId);

  if (decoded.toLowerCase().startsWith("forex:")) {
    const symbol = decoded.replace(/^forex:/i, "");
    try {
      const credentials = await getConnectedMt5Credentials();
      const tick = await mt5BridgeClient.marketTick(credentials, symbol) as Row;
      const bid = Number(tick.bid ?? 0), ask = Number(tick.ask ?? 0), last = Number(tick.last ?? 0);
      const price = last || ((bid && ask) ? (bid + ask) / 2 : bid || ask);
      if (!price) return fail("QUOTE_UNAVAILABLE", `No MT5 tick for ${symbol}`, 503);
      const time=providerQuoteTime(tick.time_msc??tick.time);if(time===null)return fail("QUOTE_UNAVAILABLE","Price timestamp is unavailable",503);
      return ok({ instrumentId: decoded, symbol, price, bid, ask,ticketProfit:credentials.environment==="real"?tick.ticketProfit:undefined, change: 0, changePercent: 0, open: price, high: price, low: price, previousClose: price, timestamp: new Date(time).toISOString(), direction: "flat", source: "provider", delayed: !isRecentMarketEvent(time) });
    } catch {
      return fail("QUOTE_PROVIDER_ERROR","Price is temporarily unavailable",502);
    }
  }

  if (decoded.toLowerCase().startsWith("coindcx-futures:")) {
    const pair = decoded.replace(/^coindcx-futures:/i, "");
    try {
      const rows = await getCoinDcxFuturesTrades(pair);
      const row = [...rows].sort((a,b)=>Number(b.timestamp)-Number(a.timestamp))[0], price = Number(row?.price ?? 0);
      const time=providerQuoteTime(row?.timestamp);if(time===null)return fail("QUOTE_UNAVAILABLE","Price timestamp is unavailable",503);
      if (!price) return fail("QUOTE_UNAVAILABLE", `No CoinDCX futures trade for ${pair}`, 503);
      return ok({ instrumentId: decoded, symbol: pair.replace(/^B-/i, "").replace("_", "/"), price, change: 0, changePercent: 0, open: price, high: price, low: price, previousClose: price, timestamp: new Date(time).toISOString(), direction: "flat", source: "provider", delayed: !isRecentMarketEvent(time) });
    } catch {
      return fail("QUOTE_PROVIDER_ERROR","Price is temporarily unavailable",502);
    }
  }

  if (indianId(decoded)) {
    try {
      const resolved = await resolveIndianInstrument(decoded);
      if (!resolved?.providerKey) return fail("MAPPING_UNAVAILABLE", `No provider-backed Upstox instrument resolved for ${decoded}`, 404, { category: "MAPPING" });
      const payload = await upstoxClient.fullQuote(resolved.providerKey);
      const quote = upstoxQuote(payload, resolved.id, resolved.symbol);
      return quote ? ok(quote) : fail("DATA_UNAVAILABLE", `Upstox returned no positive quote for ${resolved.symbol}`, 503, { category: "DATA_UNAVAILABLE" });
    } catch {
      return fail("QUOTE_PROVIDER_ERROR","Price is temporarily unavailable",502);
    }
  }

  try {
    const quote = (await quoteStore.list([decoded],"display"))[0];
    return quote ? ok(quote) : fail("QUOTE_UNAVAILABLE", "Provider quote unavailable", 404);
  } catch {
      return fail("QUOTE_PROVIDER_ERROR","Price is temporarily unavailable",502);
  }
}
