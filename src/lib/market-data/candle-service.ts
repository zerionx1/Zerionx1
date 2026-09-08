import "server-only";

import { upstoxClient } from "@/lib/brokers/upstox-client";
import {
  getCoinDcxCandles,
  getCoinDcxFuturesCandles,
} from "@/lib/brokers/coindcx-core";
import {
  getConnectedMt5Credentials,
  type Mt5UserCredentials,
} from "@/lib/brokers/connection-store";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { openBrokerSecret } from "@/lib/brokers/token-vault";
import { adminSelect } from "@/lib/supabase/admin-rest";
import { coinDcxPairFor } from "@/lib/market-data/providers/coindcx/feed-normalizer";
import { resolveIndianInstrument } from "@/lib/market-data/providers/upstox/instrument-resolver";
import { normalizeUpstoxCandles } from "@/lib/market-data/providers/upstox/candle-normalizer";
import {
  cacheFresh,
  readCachedCandles,
  writeCachedCandles,
} from "./candle-cache";
import type { Candle, Timeframe } from "@/types/market";

type Row = Record<string, unknown>;
type Mode = "user" | "scanner";

function upstoxTimeframe(value: Timeframe) {
  switch (value) {
    case "1m": return { unit: "minutes" as const, interval: 1 };
    case "3m": return { unit: "minutes" as const, interval: 3 };
    case "5m": return { unit: "minutes" as const, interval: 5 };
    case "15m": return { unit: "minutes" as const, interval: 15 };
    case "30m": return { unit: "minutes" as const, interval: 30 };
    case "1h": return { unit: "hours" as const, interval: 1 };
    case "4h": return { unit: "hours" as const, interval: 4 };
    case "1d": return { unit: "days" as const, interval: 1 };
    case "1w": return { unit: "weeks" as const, interval: 1 };
  }
}

function coinInterval(value: Timeframe) {
  if (value === "3m") return "1m";
  return new Set(["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]).has(value)
    ? value
    : "15m";
}
function futuresResolution(tf: Timeframe) {
  if (tf === "1m" || tf === "3m") return "1";
  if (["5m", "15m", "30m"].includes(tf)) return "5";
  if (tf === "1h" || tf === "4h") return "60";
  return "1D";
}
function timeframeMs(tf: Timeframe) {
  return ({
    "1m": 60_000,
    "3m": 180_000,
    "5m": 300_000,
    "15m": 900_000,
    "30m": 1_800_000,
    "1h": 3_600_000,
    "4h": 14_400_000,
    "1d": 86_400_000,
    "1w": 604_800_000,
  } as const)[tf];
}
function indiaDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function lookback(tf: Timeframe) {
  if (tf === "1m") return 7;
  if (tf === "3m" || tf === "5m") return 14;
  if (tf === "15m" || tf === "30m") return 45;
  if (tf === "1h" || tf === "4h") return 120;
  if (tf === "1d") return 730;
  return 1460;
}
function aggregate(rows: Candle[], tf: Timeframe) {
  const size = timeframeMs(tf);
  const buckets = new Map<number, Candle[]>();
  for (const candle of rows) {
    const key = Math.floor(Date.parse(candle.time) / size) * size;
    const list = buckets.get(key) ?? [];
    list.push(candle);
    buckets.set(key, list);
  }
  return [...buckets]
    .sort((a, b) => a[0] - b[0])
    .map(([time, list]) => ({
      time: new Date(time).toISOString(),
      open: list[0]!.open,
      high: Math.max(...list.map((x) => x.high)),
      low: Math.min(...list.map((x) => x.low)),
      close: list.at(-1)!.close,
      volume: list.reduce((sum, x) => sum + Number(x.volume ?? 0), 0),
    }));
}

async function scannerMt5(): Promise<Mt5UserCredentials | null> {
  const row = (
    await adminSelect(
      "broker_connections",
      "broker_key=eq.exness-mt5&status=eq.connected&select=metadata&order=updated_at.desc&limit=1",
    ).catch(() => [])
  )[0];
  const metadata = (row?.metadata ?? {}) as Row;
  const sealed = String(metadata.token_envelope ?? "");
  if (!sealed) return null;
  try {
    const token = openBrokerSecret<Record<string, unknown>>(sealed);
    const credentials: Mt5UserCredentials = {
      login: String(token.login ?? ""),
      password: String(token.password ?? ""),
      server: String(token.server ?? ""),
      environment: String(token.environment ?? "demo") === "real" ? "real" : "demo",
    };
    return credentials.login && credentials.password && credentials.server
      ? credentials
      : null;
  } catch {
    return null;
  }
}

export type CandleLoadResult = {
  instrumentId: string;
  timeframe: Timeframe;
  provider: string;
  candles: Candle[];
  cached: boolean;
  warning?: string;
};

export async function loadMarketCandles(
  instrumentId: string,
  timeframe: Timeframe = "15m",
  limit = 700,
  mode: Mode = "user",
): Promise<CandleLoadResult> {
  const id = decodeURIComponent(instrumentId);
  const cached = await readCachedCandles(id, timeframe, limit);
  if (
    cached.length >= 60 &&
    cacheFresh(cached, Math.min(timeframeMs(timeframe) * 0.8, 180_000))
  ) {
    return {
      instrumentId: id,
      timeframe,
      provider: "cache",
      candles: cached.slice(-limit),
      cached: true,
    };
  }

  let provider = "unknown";
  let fresh: Candle[] = [];
  let warning = "";

  try {
    if (id.toLowerCase().startsWith("forex:")) {
      provider = "mt5";
      const symbol = id.replace(/^forex:/i, "");
      const credentials =
        mode === "scanner" ? await scannerMt5() : await getConnectedMt5Credentials();
      if (!credentials) {
        throw new Error("No connected MT5 account is available for Forex candles");
      }
      const payload = (await mt5BridgeClient.marketCandles(
        credentials,
        symbol,
        timeframe,
        Math.min(1200, limit),
      )) as { candles?: Row[] };
      fresh = (payload.candles ?? []).map((row) => ({
        time: new Date(Number(row.time)).toISOString(),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume ?? 0),
      }));
    } else if (id.toLowerCase().startsWith("coindcx-futures:")) {
      provider = "coindcx-futures";
      const pair = id.replace(/^coindcx-futures:/i, "");
      const now = Math.floor(Date.now() / 1000);
      const from = now - 86_400 * (timeframe === "1w" ? 120 : 30);
      const payload = await getCoinDcxFuturesCandles(
        pair,
        futuresResolution(timeframe),
        from,
        now,
      );
      const source = (payload.data ?? []).map((row) => ({
        time: new Date(Number(row.time)).toISOString(),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume ?? 0),
      }));
      fresh = aggregate(source, timeframe).slice(-limit);
    } else {
      const candidate = id.replace(/^coindcx:/i, "").replace(/^crypto:/i, "");
      const genericPair = (() => {
        const value = candidate.toUpperCase().trim();
        if (value.startsWith("B-") && value.includes("_")) return value;
        if (value.includes("/")) {
          const [base, quote] = value.split("/");
          return base && quote ? `B-${base}_${quote}` : undefined;
        }
        if (value.endsWith("USDT") && value.length > 4) return `B-${value.slice(0, -4)}_USDT`;
        return undefined;
      })();
      const pair = coinDcxPairFor(candidate) ?? genericPair;
      if (pair) {
        provider = "coindcx";
        const rows = await getCoinDcxCandles(
          pair,
          coinInterval(timeframe),
          Math.min(1000, timeframe === "3m" ? limit * 3 : limit),
        );
        fresh = rows
          .map((row) => ({
            time: new Date(Number(row.time)).toISOString(),
            open: Number(row.open),
            high: Number(row.high),
            low: Number(row.low),
            close: Number(row.close),
            volume: Number(row.volume),
          }))
          .reverse();
        if (timeframe === "3m") fresh = aggregate(fresh, "3m").slice(-limit);
      } else {
        provider = "upstox";
        const resolved = await resolveIndianInstrument(id);
        const key = resolved?.providerKey;
        if (!key) throw new Error(`No provider-backed Upstox instrument resolved for ${id}`);
        const tf = upstoxTimeframe(timeframe);
        let source: unknown[][] = [];
        let intradayError: unknown = null;
        if (tf.unit === "minutes" || tf.unit === "hours" || tf.unit === "days") {
          try {
            const payload = (await upstoxClient.intradayV3(key, tf.unit, tf.interval)) as { data?: { candles?: unknown[][] } };
            source = payload.data?.candles ?? [];
          } catch (error) {
            intradayError = error;
          }
        }
        if (!source.length) {
          try {
            const payload = (await upstoxClient.historicalV3(
              key, tf.unit, tf.interval, indiaDate(), indiaDate(-lookback(timeframe)),
            )) as { data?: { candles?: unknown[][] } };
            source = payload.data?.candles ?? [];
          } catch (historicalError) {
            if (intradayError) {
              throw new Error(`Upstox intraday and historical candle requests failed: ${intradayError instanceof Error ? intradayError.message : "intraday failed"}; ${historicalError instanceof Error ? historicalError.message : "historical failed"}`);
            }
            throw historicalError;
          }
        }
        fresh = normalizeUpstoxCandles(source, limit);
      }
    }

    fresh = fresh
      .filter(
        (candle) =>
          candle.time &&
          [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite),
      )
      .slice(-limit);
    if (fresh.length) {
      await writeCachedCandles(id, timeframe, provider, fresh);
    }
  } catch (error) {
    warning = error instanceof Error ? error.message : "Candle provider unavailable";
  }

  if (fresh.length) {
    return {
      instrumentId: id,
      timeframe,
      provider,
      candles: fresh,
      cached: false,
      ...(warning ? { warning } : {}),
    };
  }
  if (cached.length) {
    return {
      instrumentId: id,
      timeframe,
      provider: "cache",
      candles: cached.slice(-limit),
      cached: true,
      warning: warning || "Provider unavailable; using persisted candles",
    };
  }
  throw new Error(warning || `No real provider candles available for ${id}`);
}
