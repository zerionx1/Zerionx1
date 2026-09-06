import { describe, expect, it } from "vitest";
import { normalizeUpstoxCandles } from "@/lib/market-data/providers/upstox/candle-normalizer";

describe("Upstox candle normalization", () => {
  it("sorts chronologically and rejects zero/invalid OHLC", () => {
    const rows = [
      ["2026-09-04T09:16:00+05:30", 101, 103, 100, 102, 20],
      ["2026-09-04T09:15:00+05:30", 100, 102, 99, 101, 10],
      ["2026-09-04T09:17:00+05:30", 0, 0, 0, 0, 0],
    ];
    const result = normalizeUpstoxCandles(rows);
    expect(result).toHaveLength(2);
    expect(result[0]?.open).toBe(100);
    expect(result[1]?.close).toBe(102);
  });
});
