// @vitest-environment node
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/ai/chat/route";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/rest", () => ({
  currentUser: async () => ({ id: "test" }),
  select: async () => [{ role: "user", content: "BTC usd trade setup" }],
  insert: async () => [{}],
}));
vi.mock("@/lib/supabase/admin-rest", () => ({ adminRest: async () => 2 }));
vi.mock("@/lib/market/quote-store", () => ({
  quoteStore: {
    list: async () =>
      ["NIFTY 50", "BTC/USDT"].map((symbol) => ({
        symbol,
        price: 100,
        source: "provider",
        instrumentId: symbol,
        delayed: false,
        timestamp: new Date().toISOString(),
      })),
  },
}));
vi.mock("@/lib/market-data/candle-service", () => ({
  loadMarketCandles: async () => {
    const now = Date.now();
    return {
      candles: Array.from({ length: 30 }, (_, i) => ({
        time: new Date(now - (30 - i) * 300000).toISOString(),
        open: 100,
        high: i < 20 ? 110 : 101,
        low: i < 20 ? 90 : 99,
        close: 100,
      })),
    };
  },
}));
it("answers both examples and uses previous instrument in same thread", async () => {
  vi.stubEnv("ZERION_AI_KEY", "fixture");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("unexpected HTTP");
    }),
  );
  for (const message of [
    "Analyze NIFTY 50 5m in INR. Direction, trigger, entry, SL and target?",
    "Hii send me probability of BTC usd trade setup",
    "Send exactly setup tp sl and Entry",
  ]) {
    const res = await POST(
      new Request("http://localhost/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({ message, threadId: crypto.randomUUID() }),
      }),
    );
    const body = await res.json();
    expect(body.data?.result?.message).toContain(
      message.includes("NIFTY") ? "NIFTY 50" : "BTC/USDT",
    );
    expect(body.data.result.message).toContain("SL 99");
    expect(body.data.result.message).not.toMatch(/WAIT/);
  }
});
