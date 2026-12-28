import { evaluateRule, type Setting } from "./chart-rules";
import type { Candle } from "@/types/market";

export type Assumptions = {
  capital: number;
  fee: number;
  slip: number;
  allocation: number;
  horizon: number;
  short: boolean;
  step: number;
};
export function closedBars(
  input: Candle[],
  duration: number,
  now = Date.now(),
) {
  const bars = new Map<number, Candle>();
  for (const b of input) {
    const at = Date.parse(b.time);
    if (
      !Number.isFinite(at) ||
      at + duration > now ||
      ![b.open, b.high, b.low, b.close].every(
        (n) => Number.isFinite(n) && n > 0,
      ) ||
      b.high < Math.max(b.open, b.close) ||
      b.low > Math.min(b.open, b.close)
    )
      continue;
    bars.set(at, b);
  }
  return Array.from(bars.entries())
    .sort(([a], [b]) => a - b)
    .map(([, b]) => b);
}
export function simulate(bars: Candle[], study: Setting, a: Assumptions) {
  let equity = a.capital,
    peak = equity,
    drawdown = 0,
    freeAt = 0,
    wins = 0,
    losses = 0,
    skipped = 0;
  const trades = [];
  for (const signal of evaluateRule(bars, study)) {
    // A signal needs a completed bar. Enter at the following open.
    const first = signal.index + 1,
      last = first + a.horizon - 1;
    const entry = bars[first],
      exit = bars[last];
    if (
      !entry ||
      !exit ||
      first < freeAt ||
      (!a.short && signal.side === "down")
    )
      continue;
    const size =
      Math.floor(
        (equity * a.allocation) /
          100 /
          (entry.open * (1 + (a.fee + a.slip) / 10000) * a.step),
      ) * a.step;
    if (!(size > 0)) {
      skipped++;
      continue;
    }
    const fees = ((entry.open + exit.close) * size * (a.fee + a.slip)) / 10000;
    const pnl =
      (exit.close - entry.open) * size * (signal.side === "up" ? 1 : -1) - fees;
    equity += pnl;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, (100 * (peak - equity)) / peak);
    if (pnl > 0) wins++;
    else if (pnl < 0) losses++;
    trades.push({
      entryTime: entry.time,
      exitTime: exit.time,
      side: signal.side === "up" ? "Buy" : "Sell",
      quantity: size,
      entry: entry.open,
      exit: exit.close,
      pnl,
      fees,
    });
    freeAt = last + 1;
  }
  return {
    wins,
    losses,
    skipped,
    total: trades.length,
    net: equity - a.capital,
    drawdown,
    trades,
  };
}
