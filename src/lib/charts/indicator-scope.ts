export const names = [
  "sma",
  "ema",
  "vwap",
  "volume",
  "rsi",
  "macd",
  "bb",
  "atr",
  "supertrend",
] as const;
export type Indicator = (typeof names)[number];
export type Choice = { name: Indicator; chart: string };
export function validChoice(item: unknown): item is Choice {
  const x = item as Choice;
  return (
    !!x &&
    names.includes(x.name) &&
    typeof x.chart === "string" &&
    x.chart.length <= 256
  );
}
export function changeScope(
  rows: Choice[],
  name: Indicator,
  id: string,
  all: boolean,
) {
  const global = rows.some((r) => r.name === name && !r.chart);
  const local = rows.some((r) => r.name === name && r.chart === id);
  if (all) {
    const others = rows.filter((r) => r.name !== name);
    return global ? others : [...others, { name, chart: "" }];
  }
  if (global) return rows;
  return local
    ? rows.filter((r) => r.name !== name || r.chart !== id)
    : [...rows, { name, chart: id }];
}
