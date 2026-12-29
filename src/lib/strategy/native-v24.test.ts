// @vitest-environment node
import { it, expect, vi } from "vitest";
import { linkStatus, accessExpiry } from "@/lib/brokers/native-link";
import { tradingQuestion } from "@/lib/ai/trading-scope";
import { UpstoxApiError } from "@/lib/brokers/upstox-errors";
import { GET as live } from "@/app/api/live/account/route";
import { GET, PATCH } from "@/app/api/notifications/inbox/route";
const { positions, rpc, select, update } = vi.hoisted(() => ({
  positions: vi.fn(),
  rpc: vi.fn(),
  select: vi.fn(),
  update: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/brokers/upstox-client", () => ({ upstoxClient: { positions } }));
vi.mock("@/lib/supabase/rest", () => ({
  currentUser: async () => ({ id: "owner" }),
  supabaseRest: rpc,
  select,
  update,
}));
vi.mock("@/lib/agents/sizing", () => ({ sizes: async () => new Map() }));
const now = Date.now(),
  iso = (delta: number) => new Date(now + delta).toISOString();
it("abandons stale broker handoffs", () =>
  expect(
    linkStatus("authorizing", { oauth_started_at: iso(-601000) }, now),
  ).toBe("disconnected"));
it("allows an ongoing broker handoff", () =>
  expect(
    linkStatus("authorizing", { oauth_started_at: iso(-15000) }, now),
  ).toBe("authorizing"));
it("distinguishes expired from connected", () => {
  expect(linkStatus("connected", { token_expires_at: iso(-1) }, now)).toBe(
    "expired",
  );
  expect(linkStatus("connected", { token_expires_at: iso(1) }, now)).toBe(
    "connected",
  );
  expect(linkStatus("disconnected", { token_expires_at: iso(1) }, now)).toBe(
    "disconnected",
  );
});
it("treats opaque access tokens as unknown expiry", () =>
  expect(accessExpiry("opaque")).toBeNull());
it("accepts a chart attachment question", () =>
  expect(tradingQuestion("Review this", false, true)).toBe(true));
it("keeps unrelated content out of follow-ups", () =>
  expect(tradingQuestion("write an essay on history", true, true)).toBe(false));
const request = () =>
  new Request(
    "https://example.org/api/live/account?broker=upstox&view=positions",
  );
it("can load chart positions without profile or balances", async () => {
  positions.mockResolvedValueOnce([{ quantity: 3 }]);
  expect((await (await live(request())).json()).data).toEqual({
    broker: "upstox",
    positions: [{ quantity: 3 }],
  });
});
it("broker expiry does not log out the app or expose provider errors", async () => {
  positions.mockRejectedValueOnce(new UpstoxApiError("private", 401));
  const response = await live(request());
  expect(response.status).toBe(409);
  expect((await response.json()).error.code).toBe("BROKER_EXPIRED");
});
const id = "fd445cdc-c993-4aa8-8997-03baa9a80368";
const patch = (body: object) =>
  PATCH(
    new Request("https://example.org/api/notifications/inbox", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  );
it("rejects malformed receipt identifiers before storage", async () => {
  expect((await patch({ id: "opportunity:invalid" })).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});
it("records a shared idea with no personal notification row", async () => {
  expect((await patch({ id: "opportunity:" + id })).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("rpc/zerion_mark_ideas", {
    method: "POST",
    body: JSON.stringify({ idea: id }),
  });
});
it("marks all active ideas on request", async () => {
  expect((await patch({ all: true })).status).toBe(200);
  expect(rpc).toHaveBeenLastCalledWith("rpc/zerion_mark_ideas", {
    method: "POST",
    body: JSON.stringify({ idea: null }),
  });
});
it("reconciles active ideas with their existing receipt on refresh", async () => {
  const read = iso(-100);
  select
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        id,
        symbol: "BTC",
        confidence: 82,
        analysis: {
          tradePlan: {
            qualityScore: 85,
            setupKey: "retest-v2-uptrend",
            probabilityState: "calibrated",
            probabilitySample: 200,
            probability: 93,
            probabilityLow: 87,
            riskReward: 3,
            entry: 10,
            stopLoss: 9,
            targets: [13],
            side: "buy",
          },
        },
      },
    ])
    .mockResolvedValueOnce([{ opportunity_id: id, read_at: read }]);
  const result = await (await GET()).json();
  expect(result.data.notifications[0]).toMatchObject({
    read_at: read,
    id: "opportunity:" + id,
  });
});
