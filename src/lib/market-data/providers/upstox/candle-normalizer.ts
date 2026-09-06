import type { Candle } from "@/types/market";

export function normalizeUpstoxCandles(rows: unknown[][], limit = 1200): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const row of rows) {
    const timeRaw = String(row[0] ?? "");
    const timeMs = Date.parse(timeRaw);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5] ?? 0);
    if (!Number.isFinite(timeMs)) continue;
    if (![open, high, low, close].every((value) => Number.isFinite(value) && value > 0)) continue;
    if (high < Math.max(open, close, low) || low > Math.min(open, close, high)) continue;
    byTime.set(timeMs, {
      time: new Date(timeMs).toISOString(),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, candle]) => candle)
    .slice(-Math.max(1, limit));
}
