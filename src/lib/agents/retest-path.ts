import type { Candle } from "@/types/market";
// Never assign profit to a bar containing both an entry and an exit.
// Exclude the partially elapsed publication minute.
export function retestPath(
  candles: Candle[],
  generated: number,
  entry: number,
  stop: number,
  target: number,
  now = Date.now(),
) {
  const end = generated + 600000;
  const bars = candles
    .filter(
      (c) =>
        Date.parse(c.time) >= generated && Date.parse(c.time) + 60000 <= now,
    )
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  let expected = Math.ceil(generated / 60000) * 60000,
    at = -1;
  for (const [i, c] of bars.entries()) {
    const t = Date.parse(c.time);
    if (at < 0 && t + 60000 > end) break;
    if (t !== expected) return { kind: "ambiguous" } as const;
    expected += 60000;
    if (at >= 0) continue;
    const hit =
      c.low <= Math.min(stop, target) || c.high >= Math.max(stop, target);
    if (c.low <= entry && c.high >= entry) {
      if (hit) return { kind: "ambiguous" } as const;
      at = i;
    } else if (hit) return { kind: "invalid" } as const;
  }
  return at >= 0
    ? ({ kind: "open", bars: bars.slice(at + 1) } as const)
    : ({ kind: now >= end ? "invalid" : "pending" } as const);
}
