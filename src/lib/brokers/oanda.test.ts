// @vitest-environment node
import { it, expect, vi, afterEach } from "vitest";
import {
  OandaMarketDataProvider,
  Denied,
  quote,
} from "@/lib/market-data/providers/oanda/adapter";
import { decide, permitted, setup, type Plan } from "./oanda-plan";
import { scanPractice, load, connect } from "./oanda-store";
import { sealBrokerSecret } from "./token-vault";
import { adminRest } from "@/lib/supabase/admin-rest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin-rest", () => ({ adminRest: vi.fn() }));
const now = Date.now();
const auth = {
  account: "101-001-1234567-001",
  token: "a".repeat(64),
  environment: "practice" as const,
};
const plan: Plan = {
  side: "BUY",
  instrument: "EUR_USD",
  entry: 1.2,
  stop: 1.1,
  target: 1.4,
  units: 100,
  capital: 125,
  risk: 20,
  start: now - 500,
  end: now + 60000,
  maxTrades: 2,
  count: 0,
  result: "",
  armed: true,
};
const info = {
  name: plan.instrument,
  minimumTradeSize: 1,
  maximumOrderUnits: 1000,
  displayPrecision: 5,
};
const tick = {
  bid: 1.19,
  ask: 1.2,
  tradeable: true,
  time: new Date(now).toISOString(),
};
const db = vi.mocked(adminRest);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  db.mockReset();
});
it("checks account identity before linking", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        account: {
          id: "different",
          currency: "USD",
          balance: "10",
          marginAvailable: "5",
          openTradeCount: 0,
          pendingOrderCount: 0,
          unrealizedPL: "0",
        },
      }),
    ),
  );
  await expect(new OandaMarketDataProvider(auth).summary()).rejects.toThrow(
    Denied,
  );
});
it("does not send a live order", async () => {
  const http = vi.fn();
  vi.stubGlobal("fetch", http);
  await expect(
    new OandaMarketDataProvider({
      ...auth,
      environment: "live",
    }).submitPractice({}),
  ).rejects.toThrow(Denied);
  expect(http).not.toHaveBeenCalled();
});
it("accepts legacy status, rejects crossed and mismatched quotes", () => {
  const raw = {
    instrument: info.name,
    time: tick.time,
    bids: [{ price: "1.19" }],
    asks: [{ price: "1.2" }],
    status: "tradeable",
  };
  expect(quote(raw, info.name)).toEqual(tick);
  expect(quote({ ...raw, tradeable: false }, info.name)?.tradeable).toBe(false);
  expect(quote({ ...raw, bids: [{ price: "1.3" }] }, info.name)).toBeNull();
  expect(quote(raw, "GBP_USD")).toBeNull();
});
it("reads split NDJSON without leaking raw account fields or heartbeats", async () => {
  const raw = {
    instrument: info.name,
    time: tick.time,
    bids: [{ price: "1.19" }],
    asks: [{ price: "1.2" }],
    tradeable: true,
    type: "PRICE",
    private: "hidden",
  };
  const text = JSON.stringify(raw);
  const http = vi.fn(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const s of [
              '{"type":"HEARTBEAT"}\n' + text.slice(0, 12),
              text.slice(12) + "\n",
            ])
              c.enqueue(new TextEncoder().encode(s));
            c.close();
          },
        }),
      ),
  );
  vi.stubGlobal("fetch", http);
  const stream = await new OandaMarketDataProvider(auth).stream(
    info.name,
    new AbortController().signal,
  );
  expect(JSON.parse(await new Response(stream).text())).toEqual(tick);
  expect(http).toHaveBeenCalledWith(
    "https://stream-fxpractice.oanda.com/v3/accounts/" +
      auth.account +
      "/pricing/stream?instruments=EUR_USD",
    expect.objectContaining({ redirect: "error" }),
  );
});
it("does not chase, exceed count, trade stale quotes or open outside the window", () => {
  expect(decide({ ...plan, armed: false }, tick, now, 5)).toBeUndefined();
  expect(
    decide({ ...plan, armed: false }, { ...tick, ask: 1.21 }, now, 5),
  ).toBe("arm");
  for (const p of [{ count: 2 }, { start: now + 1 }, { end: now }])
    expect(decide({ ...plan, ...p }, tick, now, 5)).toBeUndefined();
  for (const t of [
    { tradeable: false },
    { bid: 1.09 },
    { time: new Date(now - 12000).toISOString() },
  ])
    expect(decide(plan, { ...tick, ...t }, now, 5)).toBeUndefined();
  expect(decide(plan, tick, now, 5)).toMatchObject({
    units: "100",
    priceBound: "1.20000",
    stopLossOnFill: { price: "1.10000" },
    takeProfitOnFill: { price: "1.40000" },
  });
  expect(
    decide(
      { ...plan, side: "SELL", stop: 1.3, target: 1.12 },
      { ...tick, bid: 1.2 },
      now,
      5,
    ),
  ).toMatchObject({ units: "-100" });
});
it("requires valid direction, precision, currency, capital and cumulative risk", () => {
  expect(setup.safeParse({ ...plan, stop: 1.3 }).success).toBe(false);
  expect(permitted(plan, info, "USD")).toBe(true);
  expect(permitted(plan, info, "INR")).toBe(false);
  for (const p of [{ risk: 19 }, { capital: 119 }, { target: 1.4000001 }])
    expect(permitted({ ...plan, ...p }, info, "USD")).toBe(false);
});
it("seals the token and rejects a copied envelope", async () => {
  vi.stubEnv(
    "BROKER_TOKEN_ENCRYPTION_KEY",
    Buffer.alloc(32, 5).toString("base64"),
  );
  await connect("one", auth);
  const body = String(db.mock.calls[0]?.[1]?.body);
  expect(body).not.toContain(auth.token);
  db.mockResolvedValueOnce([{ ...JSON.parse(body), owner_id: "other" }]);
  await expect(load("other")).rejects.toThrow();
});
it("reserves once across concurrent scans and blocks replay after ambiguous response", async () => {
  vi.stubEnv(
    "BROKER_TOKEN_ENCRYPTION_KEY",
    Buffer.alloc(32, 7).toString("base64"),
  );
  const proto = OandaMarketDataProvider.prototype;
  vi.spyOn(proto, "summary").mockResolvedValue({
    id: auth.account,
    currency: "USD",
    balance: "500",
    marginAvailable: "500",
    openTradeCount: 0,
    pendingOrderCount: 0,
    unrealizedPL: "0",
  });
  vi.spyOn(proto, "instruments").mockResolvedValue([info]);
  vi.spyOn(proto, "snapshot").mockResolvedValue(tick);
  const submit = vi
    .spyOn(proto, "submitPractice")
    .mockRejectedValue(new Error("timeout"));
  const row = {
    owner_id: "one",
    metadata: {
      revision: "abc",
      v20: sealBrokerSecret({ owner: "one", auth, plan }),
    },
  };
  db.mockImplementation(async (url, init) => {
    if (!init) return [structuredClone(row)];
    if (!url.endsWith("eq." + row.metadata.revision)) return [];
    row.metadata = JSON.parse(String(init.body)).metadata;
    return [row];
  });
  await Promise.all([scanPractice(), scanPractice()]);
  await scanPractice();
  expect(submit).toHaveBeenCalledTimes(1);
});
