import { upstoxClient } from "@/lib/brokers/upstox-client";
import { sanitizedUpstoxError } from "@/lib/brokers/upstox-errors";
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
  let ts = Number(row.last_trade_time ?? Date.now());
  if (ts > 10_000_000_000_000) ts = Math.floor(ts / 1000);
  else if (ts < 10_000_000_000) ts *= 1000;
  return {
    instrumentId, symbol, price, change,
    changePercent: previousClose ? (change / previousClose) * 100 : 0,
    open: Number(ohlc.open ?? previousClose),
    high: Number(ohlc.high ?? Math.max(price, previousClose)),
    low: Number(ohlc.low ?? Math.min(price, previousClose)),
    previousClose,
    volume: Number.isFinite(Number(row.volume)) ? Number(row.volume) : undefined,
    timestamp: new Date(ts).toISOString(), direction: direction(change), source: "provider" as const, delayed: false,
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
      return ok({ instrumentId: decoded, symbol, price, bid, ask, change: 0, changePercent: 0, open: price, high: price, low: price, previousClose: price, timestamp: new Date(Number(tick.time_msc ?? Date.now())).toISOString(), direction: "flat", source: "provider", delayed: false });
    } catch (error) {
      return fail("QUOTE_PROVIDER_ERROR", error instanceof Error ? error.message : "MT5 quote unavailable", 502);
    }
  }

  if (decoded.toLowerCase().startsWith("coindcx-futures:")) {
    const pair = decoded.replace(/^coindcx-futures:/i, "");
    try {
      const rows = await getCoinDcxFuturesTrades(pair);
      const row = rows[0], price = Number(row?.price ?? 0);
      if (!price) return fail("QUOTE_UNAVAILABLE", `No CoinDCX futures trade for ${pair}`, 503);
      return ok({ instrumentId: decoded, symbol: pair.replace(/^B-/i, "").replace("_", "/"), price, change: 0, changePercent: 0, open: price, high: price, low: price, previousClose: price, timestamp: new Date(Number(row?.timestamp ?? Date.now())).toISOString(), direction: "flat", source: "provider", delayed: false });
    } catch (error) {
      return fail("QUOTE_PROVIDER_ERROR", error instanceof Error ? error.message : "CoinDCX futures quote unavailable", 502);
    }
  }

  if (indianId(decoded)) {
    try {
      const resolved = await resolveIndianInstrument(decoded);
      if (!resolved?.providerKey) return fail("MAPPING_UNAVAILABLE", `No provider-backed Upstox instrument resolved for ${decoded}`, 404, { category: "MAPPING" });
      const payload = await upstoxClient.fullQuote(resolved.providerKey);
      const quote = upstoxQuote(payload, resolved.id, resolved.symbol);
      return quote ? ok(quote) : fail("DATA_UNAVAILABLE", `Upstox returned no positive quote for ${resolved.symbol}`, 503, { category: "DATA_UNAVAILABLE" });
    } catch (error) {
      const detail = sanitizedUpstoxError(error);
      return fail("QUOTE_PROVIDER_ERROR", detail.message, detail.status >= 400 && detail.status < 600 ? detail.status : 502, detail);
    }
  }

  try {
    const quote = await quoteStore.get(decoded);
    return quote ? ok(quote) : fail("QUOTE_UNAVAILABLE", "Provider quote unavailable", 404);
  } catch (error) {
    return fail("QUOTE_PROVIDER_ERROR", error instanceof Error ? error.message : "Provider quote unavailable", 502);
  }
}
