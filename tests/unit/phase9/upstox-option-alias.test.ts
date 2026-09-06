import { describe, expect, it } from "vitest";
import { canonicalUpstoxKey } from "@/lib/market-data/providers/upstox/instrument-map";

describe("NSE option underlying aliases", () => {
  it("maps NIFTY and BANKNIFTY aliases to provider underlyings", () => {
    expect(canonicalUpstoxKey("NIFTY")).toBe("NSE_INDEX|Nifty 50");
    expect(canonicalUpstoxKey("NIFTY50")).toBe("NSE_INDEX|Nifty 50");
    expect(canonicalUpstoxKey("NIFTY BANK")).toBe("NSE_INDEX|Nifty Bank");
  });
});
