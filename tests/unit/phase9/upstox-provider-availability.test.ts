import { describe, expect, it } from "vitest";
import { isChartableProviderInstrument, markIndianStaticUnavailable } from "@/lib/market-data/providers/upstox/provider-availability";
import type { MarketInstrument } from "@/types/market";

const staticNifty: MarketInstrument = { id:"nse:NIFTY50", symbol:"NIFTY 50", displayName:"Nifty 50", market:"indian-index", exchange:"NSE", currency:"INR", tickSize:0.05, lotSize:1, enabled:true, providerRequired:true };

describe("Indian provider availability", () => {
  it("never lets a static NSE catalog row masquerade as chartable live data", () => {
    const row = markIndianStaticUnavailable(staticNifty, { code:"UDAPI1173", category:"SEARCH", message:"provider failed", status:400 });
    expect(row.providerAvailability).toBe("unavailable");
    expect(isChartableProviderInstrument(row)).toBe(false);
    expect(row.providerError?.category).toBe("SEARCH");
  });
  it("allows a resolved canonical Upstox instrument", () => {
    expect(isChartableProviderInstrument({ ...staticNifty, id:"upstox:NSE_INDEX|Nifty 50", provider:"upstox", providerKey:"NSE_INDEX|Nifty 50", providerAvailability:"available" })).toBe(true);
  });
});
