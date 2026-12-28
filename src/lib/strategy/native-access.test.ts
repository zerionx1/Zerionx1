// @vitest-environment node
import { expect, it, vi, beforeEach } from "vitest";
const db = vi.hoisted(() => ({
  currentUser: vi.fn(),
  select: vi.fn(),
  adminRest: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("@/lib/supabase/rest", () => db);
vi.mock("@/lib/supabase/admin-rest", () => db);
vi.mock("@/lib/market/quote-store", () => ({ quoteStore: {} }));
vi.mock("@/lib/agents/scan-universe", () => ({ ZERION_CORE_SCAN_SYMBOLS: [] }));
vi.mock("@/lib/market-data/candle-service", () => ({
  loadMarketCandles: vi.fn(),
}));
vi.mock("@/lib/billing/quotas", () => ({ consumeQuota: vi.fn() }));
import { GET as studies, POST as simulate } from "@/app/api/studies/route";
import { GET as chat } from "@/app/api/ai/chat/route";
beforeEach(() => {
  vi.resetAllMocks();
  db.currentUser.mockResolvedValue({ id: "demo" });
});
const req = () => new Request("https://example.test/api/studies");
it("rejects expired sessions before accessing private data", async () => {
  db.currentUser.mockRejectedValue(new Error("expired"));
  for (const res of await Promise.all([
    studies(req()),
    simulate(req()),
    chat(req()),
  ]))
    expect(res.status).toBe(401);
  expect(db.select).not.toHaveBeenCalled();
  expect(db.adminRest).not.toHaveBeenCalled();
});
it("returns all eleven studies for an authenticated session", async () => {
  expect((await (await studies(req())).json()).data.rules).toHaveLength(11);
});
it("restores the latest thread in chronological order with the owner's quota", async () => {
  db.select.mockResolvedValue([
    { thread_id: "today", content: "reply" },
    { thread_id: "other", content: "skip" },
    { thread_id: "today", content: "question" },
  ]);
  db.adminRest.mockResolvedValue([{ used: 29 }]);
  const data = (await (await chat(req())).json()).data;
  expect(data.messages.map((m: { content: string }) => m.content)).toEqual([
    "question",
    "reply",
  ]);
  expect(data.remaining).toBe(1);
  expect(db.select).toHaveBeenCalledWith(
    "ai_messages",
    expect.stringContaining("owner_id=eq.demo&"),
  );
  expect(db.adminRest).toHaveBeenCalledWith(
    expect.stringContaining("owner_id=eq.demo&"),
  );
});
it("never exposes database errors", async () => {
  db.select.mockRejectedValue(new Error("internal failure"));
  const response = await chat(req());
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("internal failure");
});
