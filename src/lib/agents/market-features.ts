import "server-only";
import { loadMarketCandles } from "@/lib/market-data/candle-service";
import type { Timeframe } from "@/types/market";
import { marketFeatures } from "./market-features-math";
export async function loadMarketFeatures(
  instrumentId: string,
  timeframe: Timeframe = "5m",
) {
  const loaded = await loadMarketCandles(
    instrumentId,
    timeframe,
    240,
    "scanner",
  );
  const bars = loaded.candles
    .filter((b) => Date.parse(b.time) + 300000 <= Date.now())
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const recent = bars.slice(-6),
    last = recent.at(-1);
  const current = recent.slice(3),
    previous = recent.slice(0, 3);
  const high = (r: typeof bars) => Math.max(...r.map((b) => b.high)),
    low = (r: typeof bars) => Math.min(...r.map((b) => b.low));
  const continuous =
    recent.length === 6 &&
    recent.every(
      (b, i) =>
        !i || Date.parse(b.time) - Date.parse(recent[i - 1]!.time) === 300000,
    );
  const structure =
    continuous && last && Date.now() - Date.parse(last.time) < 660000
      ? high(current) > high(previous) &&
        low(current) > low(previous) &&
        last.close > (high(current) + low(current)) / 2
        ? "buy"
        : high(current) < high(previous) &&
            low(current) < low(previous) &&
            last.close < (high(current) + low(current)) / 2
          ? "sell"
          : "none"
      : "none";
  return {
    structure,
    ...marketFeatures(bars),
    timeframe,
    provider: loaded.provider,
    cached: loaded.cached,
    warning: loaded.warning ?? null,
  };
}
