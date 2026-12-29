import "server-only";
import {indexSessionOpen,indexWindow} from "@/lib/market-data/index-session";
import {matchMt5} from "./core-chart";

import { getCoinDcxFuturesTrades, getCoinDcxTicker } from "@/lib/brokers/coindcx-core";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { getConnectedMt5Credentials, type Mt5UserCredentials } from "@/lib/brokers/connection-store";
import { providerQuoteTime,isRecentMarketEvent } from "@/lib/market-data/quote-time";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { coinDcxPairFor, coinDcxSymbolFor } from "@/lib/market-data/providers/coindcx/feed-normalizer";
import { resolveIndianInstrument } from "@/lib/market-data/providers/upstox/instrument-resolver";
import type { MarketQuote } from "@/types/market";

export interface QuoteStore {
  list(symbols?: string[], scope?: "user" | "scanner" | "display"): Promise<MarketQuote[]>;
  get(instrumentId: string): Promise<MarketQuote | null>;
}

type Resolved = { requested: string; symbol: string; instrumentId: string; provider: "upstox" | "coindcx" | "coindcx-futures" | "forex"; providerKey: string };
type Row = Record<string, unknown>;
const resolutionCache = new Map<string, Resolved>();
const normalize = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
const direction = (change: number): MarketQuote["direction"] => change > 0 ? "up" : change < 0 ? "down" : "flat";
const baseUrl = () => (process.env.ZERION_MARKET_DATA_BASE_URL ?? "https://zerionx1.onrender.com").replace(/\/$/, "");

function isForex(value: string) {
  const v = normalize(value.replace(/^forex:/i, ""));
  return v.startsWith("XAU") || v.startsWith("XAG") || /^(EUR|GBP|USD|JPY|AUD|NZD|CAD|CHF)(EUR|GBP|USD|JPY|AUD|NZD|CAD|CHF)$/.test(v);
}
function cryptoPair(value: string) {
  const raw = value.replace(/^coindcx(?:-futures)?:/i, "").trim().toUpperCase();
  const configured = coinDcxPairFor(raw);
  if (configured) return configured;
  if (raw.startsWith("B-") && raw.includes("_")) return raw;
  const clean = raw.replaceAll("-", "/").replaceAll("_", "/");
  const parts = clean.includes("/") ? clean.split("/").filter(Boolean) : clean.endsWith("USDT") ? [clean.slice(0, -4), "USDT"] : [];
  return parts.length === 2 ? `B-${parts[0]}_${parts[1]}` : null;
}
function looksCrypto(value: string) {
  return value.toLowerCase().startsWith("coindcx:") || value.toLowerCase().startsWith("coindcx-futures:") || Boolean(cryptoPair(value));
}

async function resolveUpstox(requested: string): Promise<Resolved | null> {
  const key=({NIFTY:"Nifty 50",NIFTY50:"Nifty 50",BANKNIFTY:"Nifty Bank",NIFTYBANK:"Nifty Bank"} as Record<string,string>)[normalize(requested)];
  const instrument = await resolveIndianInstrument(key?"upstox:NSE_INDEX|"+key:requested);
  if (!instrument?.providerKey) return null;
  return { requested, symbol: instrument.symbol, instrumentId: instrument.id, provider: "upstox", providerKey: instrument.providerKey };
}

async function resolve(requested: string): Promise<Resolved | null> {
  const cacheKey = requested.trim().toUpperCase();
  const cached = resolutionCache.get(cacheKey); if (cached) return cached;
  let resolved: Resolved | null = null;
  if (/^(?:upstox:)?(?:NSE|BSE|MCX)_[A-Z]+[|]/i.test(requested)) resolved=await resolveUpstox(requested.includes(":")?requested:"upstox:"+requested);
  else if (requested.toLowerCase().startsWith("forex:") || isForex(requested)) {
    const symbol = requested.replace(/^forex:/i, "").trim().replace("/","");
    resolved = { requested, symbol, instrumentId: `forex:${symbol}`, provider: "forex", providerKey: symbol };
  } else if (requested.toLowerCase().startsWith("coindcx-futures:")) {
    const pair = cryptoPair(requested);
    if (pair) resolved = { requested, symbol: coinDcxSymbolFor(pair), instrumentId: `coindcx-futures:${pair}`, provider: "coindcx-futures", providerKey: pair };
  } else if (looksCrypto(requested)) {
    const pair = cryptoPair(requested);
    if (pair) resolved = { requested, symbol: coinDcxSymbolFor(pair), instrumentId: `coindcx:${pair}`, provider: "coindcx", providerKey: pair };
  } else resolved = await resolveUpstox(requested);
  if (resolved) resolutionCache.set(cacheKey, resolved);
  return resolved;
}

async function resolveMany(symbols: string[]) {
  const out: Array<Resolved | null> = new Array(symbols.length).fill(null);
  const concurrency = 8;
  for (let i = 0; i < symbols.length; i += concurrency) {
    const chunk = symbols.slice(i, i + concurrency);
    const rows = await Promise.all(chunk.map(symbol=>resolve(symbol).catch(()=>null)));
    rows.forEach((row, offset) => { out[i + offset] = row; });
  }
  return out.filter((row): row is Resolved => Boolean(row));
}

async function warmScannerSubscriptions(resolved: Resolved[]) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return;
  const instruments = resolved.filter((row) => row.provider === "upstox" || row.provider === "coindcx").map((row) => row.instrumentId);
  if (!instruments.length) return;
  await fetch(`${baseUrl()}/subscriptions/scanner`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(1000), headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify({ instruments }) }).catch(() => null);
}

async function gatewaySnapshot(resolved: Resolved[]) {
  const wanted = resolved.filter((row) => row.provider === "upstox" || row.provider === "coindcx");
  if (!wanted.length) return new Map<string, MarketQuote>();
  const response = await fetch(`${baseUrl()}/quotes?symbols=${encodeURIComponent(wanted.map((row) => row.instrumentId).join(","))}`, { cache: "no-store", signal: AbortSignal.timeout(1500) }).catch(() => null);
  if (!response?.ok) return new Map();
  const payload = await response.json().catch(() => ({ data: [] })) as { data?: Row[] };
  const map = new Map<string, MarketQuote>();
  for (const row of payload.data ?? []) {
    if (!Number.isFinite(Number(row.price))) continue;
    const timestamp=providerQuoteTime(row.timestamp);
    if(timestamp===null||!isRecentMarketEvent(timestamp)||row.delayed===true)continue;
    const quote = {...row,timestamp:new Date(timestamp).toISOString(),source:"provider",delayed:false} as unknown as MarketQuote;
    map.set(String(row.instrumentId ?? "").toUpperCase(), quote);
  }
  return map;
}

function upstoxQuote(row: Row, resolved: Resolved): MarketQuote | null {
  const price = Number(row.last_price ?? row.ltp); if (!(price > 0)) return null;
  const ohlc = (row.ohlc && typeof row.ohlc === "object" ? row.ohlc : {}) as Row;
  const previousClose = Number(row.net_change!=null ? price-Number(row.net_change) : row.cp ?? ohlc.close ?? price), change = Number(row.net_change ?? price - previousClose);
  const timestamp=resolved.providerKey.startsWith("NSE_INDEX|") ? providerQuoteTime(row.timestamp)??providerQuoteTime(row.last_trade_time) : providerQuoteTime(row.last_trade_time??row.timestamp);if(timestamp===null)return null;
  return { instrumentId: resolved.instrumentId, symbol: resolved.symbol, price, change, changePercent: previousClose ? change / previousClose * 100 : 0, open: Number(ohlc.open ?? previousClose), high: Number(ohlc.high ?? Math.max(price, previousClose)), low: Number(ohlc.low ?? Math.min(price, previousClose)), previousClose, volume: Number.isFinite(Number(row.volume)) ? Number(row.volume) : undefined, timestamp: new Date(timestamp).toISOString(), direction: direction(change), source: "provider", delayed: !isRecentMarketEvent(timestamp) };
}

async function batchUpstox(resolved: Resolved[]) {
  const rows = resolved.filter((row) => row.provider === "upstox");
  const map = new Map<string, MarketQuote>(); if (!rows.length) return map;
  const response = await upstoxClient.fullQuotes(rows.map((row) => row.providerKey)) as { data?: Record<string, Row> };
  const values = Object.values(response.data ?? {});
  for (const item of rows) {
    const hit = values.find((row) => String(row.instrument_token ?? row.instrument_key ?? "") === item.providerKey) ?? values.find((row) => normalize(String(row.symbol ?? row.trading_symbol ?? "")) === normalize(item.symbol));
    if (!hit) continue; const quote = upstoxQuote(hit, item); if (quote) map.set(item.instrumentId.toUpperCase(), quote);
  }
  return map;
}

async function batchCoinDcx(resolved: Resolved[]) {
  const rows = resolved.filter((row) => row.provider === "coindcx");
  const map = new Map<string, MarketQuote>(); if (!rows.length) return map;
  try {
    const ticker = await getCoinDcxTicker();
    for (const item of rows) {
      const market = item.providerKey.replace(/^[A-Z]-/, "").replace("_", "");
      const row = ticker.find((value) => normalize(String(value.market ?? "")) === normalize(market));
      if (!row) continue;
      const price = Number(row.last_price); if (!(price > 0)) continue;
      const pct = Number(row.change_24_hour ?? 0), previousClose = pct === -100 ? price : price / (1 + pct / 100), change = price - previousClose;
      const timestamp=providerQuoteTime(row.timestamp);if(timestamp===null)continue;
      map.set(item.instrumentId.toUpperCase(), { instrumentId: item.instrumentId, symbol: item.symbol, price, change, changePercent: pct, open: previousClose, high: Number(row.high ?? price), low: Number(row.low ?? price), previousClose, volume: Number(row.volume ?? 0), timestamp: new Date(timestamp).toISOString(), direction: direction(change), source: "provider", delayed: !isRecentMarketEvent(timestamp) });
    }
  } catch {}
  return map;
}

async function batchCoinDcxFutures(resolved: Resolved[]) {
  const rows = resolved.filter((row) => row.provider === "coindcx-futures");
  const map = new Map<string, MarketQuote>();
  await Promise.all(rows.map(async (item) => {
    try {
      const trades = await getCoinDcxFuturesTrades(item.providerKey);
      const sorted = [...trades].sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
      const latest = sorted[0];
      if (!latest) return;
      const price = Number(latest.price); if (!(price > 0)) return;
      const previousClose = Number(sorted[1]?.price ?? price), change = price - previousClose;
      const prices = sorted.slice(0, 50).map((trade) => Number(trade.price)).filter((value) => Number.isFinite(value) && value > 0);
      const timestamp=providerQuoteTime(latest.timestamp);if(timestamp===null)return;
      map.set(item.instrumentId.toUpperCase(), { instrumentId: item.instrumentId, symbol: item.symbol, price, change, changePercent: previousClose ? change / previousClose * 100 : 0, open: previousClose, high: prices.length ? Math.max(...prices) : price, low: prices.length ? Math.min(...prices) : price, previousClose, volume: sorted.slice(0, 50).reduce((sum, trade) => sum + Number(trade.quantity ?? 0), 0), timestamp: new Date(timestamp).toISOString(), direction: direction(change), source: "provider", delayed: !isRecentMarketEvent(timestamp) });
    } catch {}
  }));
  return map;
}

async function scannerMt5Credentials():Promise<Mt5UserCredentials|null>{
 // Never use another customer's trading account as a platform data feed.
 const login=process.env.MT5_DATA_LOGIN?.trim()??"",password=process.env.MT5_DATA_PASSWORD??"",server=process.env.MT5_DATA_SERVER?.trim()??"";
 return login&&password&&server?{login,password,server,environment:"demo"}:null;
}

async function mt5Quote(resolved: Resolved, credentials: Mt5UserCredentials): Promise<MarketQuote | null> {
  try {
    if(["EURUSD","XAUUSD"].includes(resolved.providerKey)){
      const body=await mt5BridgeClient.marketSymbols(credentials,resolved.providerKey);
      const symbols=Array.isArray(body.symbols)?body.symbols.map(r=>({symbol:String(r.name??"")})):[];
      const hit=matchMt5(symbols,resolved.providerKey);
      if(!hit)return null;
      resolved={...resolved,providerKey:hit.symbol,instrumentId:"forex:"+hit.symbol};
    }
    const [tickPayload, candlePayload] = await Promise.all([mt5BridgeClient.quoteTick(credentials, resolved.providerKey), mt5BridgeClient.quoteCandles(credentials, resolved.providerKey).catch(()=>({candles:[]}))]);
    const tick = tickPayload as Row, candles = Array.isArray((candlePayload as { candles?: unknown[] }).candles) ? (candlePayload as { candles: Row[] }).candles : [];
    const latest = candles.at(-1) ?? {}, previous = candles.at(-2) ?? latest;
    const bid = Number(tick.bid ?? 0), ask = Number(tick.ask ?? 0), last = Number(tick.last ?? tick.price ?? 0), price = last > 0 ? last : bid > 0 && ask > 0 ? (bid + ask) / 2 : 0; if (!(price > 0)) return null;
    const timestamp=providerQuoteTime(tick.time_msc??tick.time);if(timestamp===null)return null;
    const previousClose = Number(previous.close ?? latest.open ?? price), change = price - previousClose;
    return { instrumentId: resolved.instrumentId, symbol: resolved.symbol, price, change, changePercent: previousClose ? change / previousClose * 100 : 0, open: Number(latest.open ?? previousClose), high: Math.max(Number(latest.high ?? price), price), low: Math.min(Number(latest.low ?? price), price), previousClose, volume: Number(latest.volume ?? 0), timestamp: new Date(timestamp).toISOString(), direction: direction(change), source: "provider", delayed: !isRecentMarketEvent(timestamp) };
  } catch { return null; }
}

class LiveQuoteStore implements QuoteStore {
  async list(symbols = ["NIFTY 50", "BANKNIFTY", "RELIANCE", "TCS", "HDFCBANK", "BTC/USDT", "ETH/USDT", "SOL/USDT"], scope:"user"|"scanner"|"display"="user") {
    const all = await resolveMany([...new Set(symbols.map((symbol) => symbol.trim()).filter(Boolean))]);
    const isIndex=(item:Resolved)=>item.provider==="upstox"&&item.providerKey.startsWith("NSE_INDEX|");
    const skipIndex = scope==="scanner" && all.some(isIndex) && !(await indexSessionOpen(upstoxClient.indexSession));
    const resolved=skipIndex?all.filter(item=>!isIndex(item)):all;
    const [gateway] = scope==="display"||!process.env.ZERION_MARKET_DATA_BASE_URL?[new Map<string,MarketQuote>()]:await Promise.all([gatewaySnapshot(resolved),warmScannerSubscriptions(resolved)]);
    const missing = resolved.filter((item) => !gateway.has(item.instrumentId.toUpperCase()));
    const [upstox, coindcx, coindcxFutures, mt5Credentials] = await Promise.all([
      batchUpstox(missing).catch(()=>new Map<string,MarketQuote>()),
      batchCoinDcx(missing), batchCoinDcxFutures(missing),
      !missing.some(item=>item.provider==="forex") ? null : scope==="scanner"
        ? scannerMt5Credentials() : getConnectedMt5Credentials().catch(()=>scannerMt5Credentials())
    ]);
    const forexRows = mt5Credentials ? await Promise.all(missing.filter((row) => row.provider === "forex").map((row) => mt5Quote(row, mt5Credentials))) : [];
    const forex = new Map(forexRows.filter((row): row is MarketQuote => Boolean(row)).map((row) => [row.instrumentId.toUpperCase(), row]));
    const available=resolved.map((item) => gateway.get(item.instrumentId.toUpperCase()) ?? upstox.get(item.instrumentId.toUpperCase()) ?? coindcx.get(item.instrumentId.toUpperCase()) ?? coindcxFutures.get(item.instrumentId.toUpperCase()) ?? forex.get(item.instrumentId.toUpperCase()) ?? null).filter((row): row is MarketQuote => Boolean(row));
    return indexWindow()?available:available.map(q=>q.instrumentId.includes("NSE_INDEX|")?{...q,delayed:true}:q);
  }
  async get(instrumentId:string) {
    const direct=(await this.list([instrumentId],"display"))[0];
    if(direct && !direct.delayed && isRecentMarketEvent(direct.timestamp))return direct;
    if(!process.env.ZERION_MARKET_DATA_BASE_URL)return direct??null;
    return (await this.list([instrumentId]))[0]??direct??null;
  }
}

export const quoteStore: QuoteStore = new LiveQuoteStore();
