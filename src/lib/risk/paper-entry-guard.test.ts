import { describe, it, expect } from "vitest";
import { paperEntryGuard } from "./paper-entry-guard";
import type { MarketQuote } from "@/types/market";
import type { PaperAccount } from "@/types/paper-trading";
import type { TradingRiskControls } from "@/types/risk-controls";
const account = { equity: 10000, dailyPnl: 0 } as PaperAccount;
const controls = {
  mode: "paper",
  dailyMaxLoss: 100,
  dailyProfitTarget: null,
  maxLossPerTrade: 50,
  riskPerTradePct: 1,
  maxOpenPositions: 3,
  maxTradesPerDay: 10,
  maxTotalExposure: 5000,
  stopAfterDailyLoss: true,
  stopAfterDailyTarget: false,
  minRiskReward: 2,
} as TradingRiskControls;
const quote = {
  source: "provider",
  delayed: false,
  timestamp: new Date().toISOString(),
  price: 100,
} as MarketQuote;
const base = {
  account,
  controls,
  quote,
  positions: [],
  orders: [],
  side: "buy" as const,
  quantity: 5,
  stopLoss: 95,
  target: 110,
};
describe("paper entry protection", () => {
  it.each([
    "forex:XAUUSDm",
    "forex:XAUUSD",
    "coindcx:B-BTC_USDT",
    "coindcx-futures:B-ETH_USDT",
  ])("does not book %s as rupees", (instrumentId) => {
    expect(
      paperEntryGuard({
        ...base,
        account: { ...account, currency: "INR" },
        quote: { ...quote, instrumentId },
      }),
    ).toMatch(/currency/);
  });
  it.each(["upstox:NSE_INDEX|Nifty 50", "coindcx:I-BTC_INR"])(
    "permits same-currency quotes for %s",
    (instrumentId) => {
      expect(
        paperEntryGuard({
          ...base,
          account: { ...account, currency: "INR" },
          quote: { ...quote, instrumentId },
        }),
      ).toBeNull();
    },
  );
  it("allows a recent price with valid risk geometry", () =>
    expect(paperEntryGuard(base)).toBeNull());
  it("rejects stale prices and missing stops", () => {
    expect(
      paperEntryGuard({
        ...base,
        quote: { ...quote, timestamp: "2020-01-01T00:00:00Z" },
      }),
    ).toMatch(/recent/);
    expect(paperEntryGuard({ ...base, stopLoss: undefined })).toMatch(
      /stop loss/,
    );
  });
  it("blocks daily losses and excessive trade risk", () => {
    expect(
      paperEntryGuard({ ...base, account: { ...account, dailyPnl: -100 } }),
    ).toMatch(/daily loss/);
    expect(paperEntryGuard({ ...base, quantity: 20 })).toMatch(/maximum risk/);
  });
  it("rejects reversed levels and low reward", () => {
    expect(paperEntryGuard({ ...base, stopLoss: 105 })).toMatch(/correct side/);
    expect(paperEntryGuard({ ...base, target: 102 })).toMatch(/risk-to-reward/);
  });
});
it("allows blank protection on a manual order while checking supplied levels", () => {
  const manual = {
    ...base,
    manualChart: true,
    stopLoss: undefined,
    target: undefined,
  };
  expect(paperEntryGuard(manual)).toBeNull();
  expect(paperEntryGuard({ ...manual, target: 102 })).toBeNull();
  expect(paperEntryGuard({ ...manual, side: "sell", stopLoss: 98 })).toMatch(
    /correct side/,
  );
  expect(
    paperEntryGuard({ ...manual, account: { ...account, dailyPnl: -150 } }),
  ).toMatch(/daily loss/);
});
it("requires a conversion for a USDT paper order on an INR account", () => {
  const crypto = {
    ...base,
    account: { ...account, currency: "INR" },
    manualChart: true,
    quote: { ...quote, instrumentId: "coindcx:B-BTC_USDT" },
  };
  expect(paperEntryGuard(crypto)).toMatch(/currency/);
  expect(paperEntryGuard({ ...crypto, paperRate: 90 })).toBeNull();
});
