import { describe, expect, it } from "vitest";
import { tradeGeometry } from "@/lib/risk/trade-geometry";

describe("trade probability/execution geometry boundary", () => {
  it("measures the actual user-selected risk reward instead of forcing 1:3", () => {
    expect(tradeGeometry("buy", 100, 95, 105)).toMatchObject({ valid: true, risk: 5, reward: 5, riskReward: 1 });
    expect(tradeGeometry("buy", 100, 95, 115).riskReward).toBe(3);
  });
  it("rejects inverted stop/target geometry", () => {
    expect(tradeGeometry("buy", 100, 105, 115).valid).toBe(false);
    expect(tradeGeometry("sell", 100, 95, 85).valid).toBe(false);
  });
});
