// @vitest-environment node
import { it, expect, vi, beforeEach } from "vitest";
import { arm, supervisePaper, instruments } from "./supervisor";
const { adminSelect, adminRest, list } = vi.hoisted(() => ({
  adminSelect: vi.fn(),
  adminRest: vi.fn(),
  list: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin-rest", () => ({ adminRest, adminSelect }));
vi.mock("@/lib/market/quote-store", () => ({ quoteStore: { list } }));
const key = instruments[2]!;
const quote = {
  source: "provider",
  delayed: false,
  price: 101,
  instrumentId: key,
};
const idea = () => ({
  id: "signal",
  symbol: "BTC/USDT",
  confidence: 85,
  generated_at: new Date(Date.now() - 120000).toISOString(),
  expires_at: new Date(Date.now() + 900000).toISOString(),
  analysis: {
    tradePlan: {
      side: "buy",
      instrumentId: key,
      entry: 100,
      stopLoss: 95,
      targets: [115],
      riskReward: 3,
      qualityScore: 90,
      probability: 95,
      probabilitySample: 200,
      probabilityLow: 90,
      probabilityState: "calibrated",
      setupKey: "retest-v2-uptrend",
    },
  },
});
beforeEach(() => {
  vi.resetAllMocks();
  const timestamp = new Date().toISOString();
  list.mockResolvedValue([
    { ...quote, timestamp },
    { ...quote, instrumentId: "coindcx:B-USDT_INR", price: 85, timestamp },
  ]);
  adminSelect.mockImplementation(async (table) =>
    table === "paper_accounts"
      ? [{ currency: "INR", equity: 100000, buying_power: 100000 }]
      : [],
  );
  adminRest.mockResolvedValue([{ state: "waiting" }]);
});
it("arms the original level for only the remaining minutes without recording a fill", async () => {
  const row = idea();
  const result = await arm("u", "a", row, 1);
  expect(result?.state).toBe("waiting");
  expect(adminRest).toHaveBeenCalledOnce();
  const [table, options] = adminRest.mock.calls[0]!;
  expect(table).toBe("paper_retests");
  expect(JSON.parse(options.body)).toMatchObject({
    entry: 100,
    last_price: 101,
    sl: 95,
    tp: 115,
    owner_id: "u",
    expires_at: new Date(Date.parse(row.generated_at) + 600000).toISOString(),
  });
});
it("blocks duplicate positions, excessive risk and missing exchange rates", async () => {
  adminSelect.mockResolvedValueOnce([{ instrument_id: key }]);
  await expect(arm("u", "a", idea(), 1)).rejects.toThrow("account");
  await expect(arm("u", "a", idea(), 500)).rejects.toThrow("size");
  list.mockResolvedValueOnce([
    { ...quote, timestamp: new Date().toISOString() },
  ]);
  await expect(arm("u", "a", idea(), 1)).rejects.toThrow("quote");
  expect(adminRest).not.toHaveBeenCalled();
});
it("expires watches without manufacturing a price, isolates FX data", async () => {
  adminSelect
    .mockResolvedValueOnce([{ id: "w", instrument: key }])
    .mockResolvedValueOnce([
      { market: "forex", instrument_id: "forex:XAUUSD" },
    ]);
  list.mockResolvedValueOnce([]);
  await supervisePaper();
  expect(adminRest).toHaveBeenCalledOnce();
  expect(JSON.parse(adminRest.mock.calls[0]![1].body)).toEqual({
    watch_id: "w",
    px: null,
    observed: null,
    fx: null,
  });
});
