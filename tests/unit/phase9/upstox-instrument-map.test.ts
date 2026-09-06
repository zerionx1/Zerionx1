import { describe, expect, it } from "vitest";
import { canonicalUpstoxKey } from "@/lib/market-data/providers/upstox/instrument-map";

describe("Indian canonical instrument map", () => {
  it("resolves NIFTY aliases", () => {
    expect(canonicalUpstoxKey("NIFTY")).toBe("NSE_INDEX|Nifty 50");
    expect(canonicalUpstoxKey("nse:NIFTY50")).toBe("NSE_INDEX|Nifty 50");
  });
  it("resolves BANKNIFTY and RELIANCE", () => {
    expect(canonicalUpstoxKey("BANK NIFTY")).toBe("NSE_INDEX|Nifty Bank");
    expect(canonicalUpstoxKey("RELIANCE")).toBe("NSE_EQ|INE002A01018");
  });
});
