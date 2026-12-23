import type { MarketTick } from "@/types/market-data";

const BASE = "https://biquote.io";
const PROVIDER = "biquote-indicative";
const FRAMES = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "30m": 1_800_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 } as const;
export type ResearchFrame = keyof typeof FRAMES;
type Row = Record<string, unknown>;
function record(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid indicative provider response");
  return value as Row;
}
function symbolKey(input: string): string {
  const key = input.trim().toUpperCase().replace(/\//g, "");
  if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(key)) throw new Error("Invalid research symbol");
  return key;
}
function price(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) throw new Error("Invalid indicative price");
  return v;
}
function timestamp(v: unknown): number {
  if (typeof v !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(v)) throw new Error("Invalid provider timestamp");
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t <= 0) throw new Error("Invalid provider timestamp");
  return t;
}
export type ResearchTick = MarketTick & { quality: "indicative" | "stale"; executable: false };
export function parseResearchTick(raw: unknown, expected: string, now = Date.now()): ResearchTick {
  const r = record(raw);
  const key = symbolKey(expected);
  if (r.symbol !== key) throw new Error("Indicative symbol mismatch");
  const bid = price(r.bid), ask = price(r.ask), mid = price(r.mid);
  if (ask < bid || mid < bid || mid > ask) throw new Error("Invalid indicative spread");
  const eventTime = timestamp(r.timestamp);
  if (eventTime > now + 1000) throw new Error("Future provider timestamp");
  const fresh = r.stale === false && r.marketState === "open" && now - eventTime <= 20_000;
  return { symbolId: PROVIDER + ":" + key, sequence: 0, eventTime, receivedAt: now,
    price: mid, size: 0, bid, ask, source: PROVIDER, quality: fresh ? "indicative" : "stale", executable: false };
}
export interface ResearchCandle {
  symbol: string; timeframe: ResearchFrame; openTime: number; closeTime: number;
  open: number; high: number; low: number; close: number;
  quality: "indicative"; complete: boolean; backfilled: boolean; executable: false;
}
export function parseResearchCandles(raw: unknown, symbol: string, frame: ResearchFrame, now = Date.now()): ResearchCandle[] {
  const r = record(raw), key = symbolKey(symbol);
  if (!Object.hasOwn(FRAMES, frame) || r.symbol !== key || r.interval !== frame || !Array.isArray(r.bars)) throw new Error("Invalid indicative candle series");
  const seen = new Set<number>();
  return r.bars.map((item): ResearchCandle => {
    const b = record(item), openTime = timestamp(b.openTime), closeTime = openTime + FRAMES[frame];
    const open = price(b.open), high = price(b.high), low = price(b.low), close = price(b.close);
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low || openTime > now + 1000 || seen.has(openTime) || typeof b.isOpen !== "boolean") throw new Error("Invalid indicative candle");
    seen.add(openTime);
    return { symbol: key, timeframe: frame, openTime, closeTime, open, high, low, close, quality: "indicative", complete: !b.isOpen && closeTime <= now, backfilled: b.backfilled === true, executable: false };
  }).sort((a,b) => a.openTime - b.openTime);
}
async function read(path: string, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(BASE + path, { method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Indicative provider unavailable (" + response.status + ")");
  return response.json();
}
/** Research only. No broker credentials, orders, public raw-data endpoint or executable quote conversion. */
export class ForexResearchClient {
  constructor(private readonly fetcher: typeof fetch = fetch) {}
  async symbols() {
    const rows = await read("/api/symbols?quotedWithinDays=7", this.fetcher);
    if (!Array.isArray(rows)) throw new Error("Invalid indicative catalogue");
    return rows.map(record).filter(r => r.type === "Forex" || r.type === "Commodity" || r.type === "Crypto")
      .filter(r => typeof r.name === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(r.name))
      .map(r => ({ symbol: symbolKey(String(r.name)), description: String(r.description ?? r.name), type: String(r.type), source: PROVIDER, executable: false as const }));
  }
  async quote(symbol: string): Promise<ResearchTick> {
    const key = symbolKey(symbol);
    return parseResearchTick(await read("/api/" + encodeURIComponent(key) + "?allowStale=false", this.fetcher), key);
  }
  async candles(symbol: string, frame: ResearchFrame, limit = 100): Promise<ResearchCandle[]> {
    if (!Object.hasOwn(FRAMES, frame) || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("Invalid indicative candle request");
    const key = symbolKey(symbol);
    const query = new URLSearchParams({ interval: frame, limit: String(limit) });
    return parseResearchCandles(await read("/api/" + encodeURIComponent(key) + "/ohlc?" + query.toString(), this.fetcher), key, frame);
  }
}
