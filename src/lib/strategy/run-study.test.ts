import { describe, it, expect } from "vitest";
import { simulate, closedBars } from "./run-study";
import { rules, evaluateRule } from "./chart-rules";
import { passesHistoryFilter } from "../agents/high-probability";
const sample = Array.from({ length: 320 }, (_, i) => {
  const close = 100 + 8 * Math.sin(i / 6) + Math.cos(i / 3);
  return {
    time: new Date(i * 60000).toISOString(),
    open: close + 0.3,
    close,
    high: close + 1,
    low: close - 2,
    volume: 10 + i,
  };
});
const settings = {
  capital: 100000,
  fee: 5,
  slip: 3,
  allocation: 25,
  horizon: 6,
  short: true,
  step: 25,
};
const pref = {
  rule: 0,
  id: "abc",
  name: "Study",
  fast: 5,
  slow: 15,
  hidden: false,
};
describe("native strategy reports", () => {
  rules.forEach(([name], rule) =>
    it(name + " uses the same closed signals as the chart", () => {
      const study = { ...pref, rule };
      const signals = evaluateRule(sample, study);
      expect(evaluateRule(sample.slice(0, 177), study)).toEqual(
        signals.filter((s) => s.index < 177),
      );
      const report = simulate(sample, study, settings);
      const expected = signals.filter(
        (s) => s.index + settings.horizon < sample.length,
      );
      expect(report.trades[0]?.entryTime).toBe(
        expected.length ? sample[expected[0]!.index + 1]!.time : undefined,
      );
      for (const [i, trade] of report.trades.entries()) {
        const start = sample.findIndex((c) => c.time === trade.entryTime);
        expect(signals.some((s) => s.index === start - 1)).toBe(true);
        expect(trade.entry).toBe(sample[start]!.open);
        expect(trade.exit).toBe(sample[start + 5]!.close);
        expect(trade.quantity % 25).toBe(0);
        expect(trade.fees).toBeCloseTo(
          (trade.entry + trade.exit) * trade.quantity * 0.0008,
        );
        if (i)
          expect(report.trades[i - 1]!.exitTime < trade.entryTime).toBe(true);
      }
    }),
  );
  it("drops duplicate, malformed and forming candles", () => {
    expect(
      closedBars(
        [sample[2]!, sample[1]!, sample[1]!, { ...sample[0]!, high: 1 }, sample[3]!],
        60000,
        180000,
      ),
    ).toEqual([sample[1]!, sample[2]!]);
  });
  it("never forces a lot outside the allocation", () => {
    const r = simulate(sample, pref, { ...settings, capital: 100 });
    expect(r.total).toBe(0);
    expect(r.skipped).toBeGreaterThan(0);
  });
  it("honours long only", () => {
    const r = simulate(sample, pref, { ...settings, short: false });
    expect(r.total).toBeGreaterThan(0);
    expect(r.trades.every((t) => t.side === "Buy")).toBe(true);
  });
  it("requires calibrated evidence for proposals", () => {
    const plan = {
      probabilityState: "calibrated",
      probability: 90,
      probabilitySample: 40,
    };
    expect(passesHistoryFilter({ tradePlan: plan })).toBe(true);
    for (const change of [
      { probabilitySample: 39 },
      { probability: 89.9 },
      { probability: 110 },
      { probabilityState: "collecting" },
    ])
      expect(passesHistoryFilter({ tradePlan: { ...plan, ...change } })).toBe(
        false,
      );
  });
});
