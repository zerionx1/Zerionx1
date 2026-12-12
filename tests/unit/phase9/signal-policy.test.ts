import { describe, expect, it } from "vitest";
import { qualifiesForPublication } from "@/lib/agents/signal-policy";

type Candidate = Parameters<typeof qualifiesForPublication>[0];
function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    symbol: "NIFTY 50", price: 25000, direction: "long-watch", confidence: 76,
    reason: "test", source: "provider", requiresUserApproval: true,
    tradePlan: { side: "buy", entry: 25000, stopLoss: 24950, targets: [25150], support: 24940, resistance: 25100, instrumentId: "upstox:NSE_INDEX|Nifty 50", executionSymbol: "NSE_INDEX|Nifty 50", trailing: { enabled: true, trigger: 25060, distance: 30 }, riskReward: 3, qualityScore: 80, maxLossPercent: .2, maxProfitPercent: .6, validityMinutes: 15, invalidation: "stop" },
    ...overrides,
  };
}

describe("signal publication policy", () => {
  it("publishes only a qualified Zerion suggestion", () => {
    expect(qualifiesForPublication(candidate())).toBe(true);
    expect(qualifiesForPublication(candidate({ confidence: 69 }))).toBe(false);
    expect(qualifiesForPublication(candidate({ direction: "neutral" }))).toBe(false);
  });
  it("keeps Zerion suggestion baseline at 1:3", () => {
    const weak = candidate(); weak.tradePlan.riskReward = 1;
    expect(qualifiesForPublication(weak)).toBe(false);
  });
});
