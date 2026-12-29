import type { Candle } from "@/types/market";
export function subject(text: string) {
  const q = text.toUpperCase().replace(/[ _/-]/g, "");
  if (/BANKNIFTY|NIFTYBANK/.test(q)) return "BANKNIFTY";
  if (q.includes("NIFTY")) return "NIFTY50";
  if (/BTC|BITCOIN/.test(q)) return "BTCUSDT";
  if (/ETHEREUM|ETHUSD|\bETH\b/i.test(text)) return "ETHUSDT";
  if (/SOLANA|SOLUSD/.test(q) || /\bSOL\b/i.test(text)) return "SOLUSDT";
  if (/GOLD|XAU/.test(q)) return "XAUUSD";
  if (q.includes("EURUSD")) return "EURUSD";
  return "";
}
export function readRange(series: Candle[], period: number, now = Date.now()) {
  const bars = series
    .filter(
      (c) =>
        Date.parse(c.time) + period <= now &&
        c.high >= c.close &&
        c.close >= c.low &&
        c.low > 0,
    )
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(-60);
  const last = bars.at(-1);
  if (
    !last ||
    bars.length < 20 ||
    now - Date.parse(last.time) > period * 2 + 30000
  )
    return null;
  const recent = bars.slice(-6);
  if (
    recent.some(
      (c, i) =>
        i > 0 &&
        Date.parse(c.time) - Date.parse(recent[i - 1]!.time) !== period,
    )
  )
    return null;
  const high = Math.max(...recent.map((c) => c.high)),
    low = Math.min(...recent.map((c) => c.low));
  if (!(high > low)) return null;
  const above = bars.filter((c) => c.high > high).map((c) => c.high);
  const below = bars.filter((c) => c.low < low).map((c) => c.low);
  return {
    high,
    low,
    upper: above.length ? Math.min(...above) : null,
    lower: below.length ? Math.max(...below) : null,
    close: last.close,
    closedAt: new Date(Date.parse(last.time) + period).toISOString(),
  };
}
export function rangeReply(
  label: string,
  r: ReturnType<typeof readRange>,
  price: number | null,
) {
  if (!r || price == null)
    return (
      label +
      "\nFresh quotes and consecutive closed candles are both required. Live levels are unavailable for this interval."
    );
  const bias =
    price > r.high
      ? "Above resistance"
      : price < r.low
        ? "Below support"
        : price > (r.low + r.high) / 2
          ? "Upper half of range"
          : "Lower half of range";
  const line = (up: boolean) => {
    const entry = up ? r.high : r.low,
      stop = up ? r.low : r.high,
      t = up ? r.upper : r.lower;
    const rr = t ? Math.abs(t - entry) / (r.high - r.low) : 0;
    return (
      (up ? "Long" : "Short") +
      " if a candle closes " +
      (up ? "above " : "below ") +
      entry +
      " and the retest holds.\nRetest " +
      entry +
      " · SL " +
      stop +
      " · " +
      (t
        ? "Next level " + t + " (" + rr.toFixed(2) + "R)"
        : "No visible target")
    );
  };
  return [
    label + " · " + price,
    "Last close · " +
      new Date(r.closedAt).toLocaleTimeString("en-GB", {
        timeZone: "Asia/Kolkata",
      }) +
      " IST",
    bias + " · " + r.low + " – " + r.high,
    line(true),
    line(false),
    "Conditional levels from six closed candles. No verified odds or approved order.",
  ].join("\n");
}
