import { describe, expect, it } from "vitest";
import type { MarketInstrument } from "@/types/market";
import { belongsToWorkspace, marketSuggestions, matchForexCatalog, workspaceInstrumentHref } from "./workspace-search";
const instrument = (id: string, market: MarketInstrument["market"]): MarketInstrument => ({
  id, market, symbol: "EURUSD", displayName: "Example", exchange: "Example", currency: "USD", tickSize: 0.01, lotSize: 1, enabled: true,
});
describe("market workspace isolation", () => {
  it("prioritizes NIFTY and isolates all Indian segments, futures crypto and indicative Forex", () => {
    expect(marketSuggestions.india[0]).toBe("NIFTY 50");
    expect(belongsToWorkspace(instrument("upstox:NSE_INDEX|Nifty 50", "indian-index"), "india")).toBe(true);
    expect(belongsToWorkspace(instrument("upstox:NSE_FO|1", "indian-options"), "india")).toBe(true);
    expect(belongsToWorkspace(instrument("coindcx-futures:B-BTC_USDT", "crypto"), "crypto")).toBe(true);
    expect(belongsToWorkspace(instrument("coindcx:BTC", "crypto"), "india")).toBe(false);
    expect(belongsToWorkspace(instrument("forex:EURUSD", "forex"), "forex")).toBe(false);
    expect(belongsToWorkspace(instrument("biquote-research:EURUSD", "forex"), "forex")).toBe(true);
  });
  it("normalizes pair search without mixing crypto or commodity results", () => {
    const rows = [{symbol:"EURUSD",description:"Euro USD",type:"Forex"},{symbol:"EURUSD.X",description:"Euro USD",type:"Forex"},{symbol:"BTCUSD",description:"BTC USD",type:"Crypto"}];
    expect(matchForexCatalog(rows,"eur/usd").map(row => row.symbol)).toEqual(["EURUSD","EURUSD.X"]);
    expect(matchForexCatalog(rows,"BTC")).toEqual([]);
  });
  it("routes indicative data to its own non-executable terminal", () => {
    expect(workspaceInstrumentHref(instrument("biquote-research:EURUSD","forex"))).toBe("/dashboard/markets/forex?symbol=EURUSD&tf=15m");
  });
});
