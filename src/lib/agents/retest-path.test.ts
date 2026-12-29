import { it, expect } from "vitest";
import { retestPath } from "./retest-path";
import { verifiedSetup } from "./high-probability";
import { subject, readRange } from "../ai/price-context";
const bar = (i: number, low = 99, high = 101) => ({
  time: new Date(i * 60000).toISOString(),
  open: 100,
  close: 100,
  high,
  low,
  volume: 0,
});
it("ignores the publication minute, requires a retest and does not count ambiguous hits", () => {
  const path = (bars: ReturnType<typeof bar>[]) =>
    retestPath(bars, 5, 100, 95, 115, 720000);
  expect(path([bar(0)]).kind).toBe("invalid");
  expect(path([bar(1, 98, 116)]).kind).toBe("ambiguous");
  expect(path([bar(1, 110, 116), bar(2)]).kind).toBe("invalid");
  expect(path([bar(1, 101, 104), bar(2), bar(3)])).toEqual({
    kind: "open",
    bars: [bar(3)],
  });
  expect(path([bar(1), bar(3)]).kind).toBe("ambiguous");
});
it("never publishes pooled or weak signals", () => {
  const tradePlan = {
    setupKey: "retest-v2-uptrend",
    probabilityState: "calibrated",
    probability: 92,
    probabilityLow: 83,
    probabilitySample: 150,
  };
  expect(verifiedSetup({ tradePlan })).toBe(true);
  for (const diff of [
    { setupKey: "old" },
    { probability: 88 },
    { probabilityLow: 60 },
    { probabilitySample: 12 },
  ])
    expect(verifiedSetup({ tradePlan: { ...tradePlan, ...diff } })).toBe(false);
});
it("distinguishes index aliases and rejects stale levels", () => {
  expect(subject("Bank Nifty")).toBe("BANKNIFTY");
  expect(subject("BTC usd")).toBe("BTCUSDT");
  const bars = Array.from({ length: 21 }, (_, i) => bar(i));
  expect(readRange(bars, 60000, 21 * 60000)?.low).toBe(99);
  expect(readRange(bars, 60000, 25 * 60000)).toBeNull();
});
