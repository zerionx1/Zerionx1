import { describe, expect, it } from "vitest";
import { clampUpstoxSearchRecords, normalizeUpstoxSearchFilters, upstoxMarketCredentialPolicy } from "@/lib/brokers/upstox-policy";

describe("Upstox market-data policy", () => {
  it("never allows Instrument Search records above 30", () => {
    expect(clampUpstoxSearchRecords(100)).toBe(30);
    expect(new URLSearchParams(normalizeUpstoxSearchFilters("page_number=1&records=100")).get("records")).toBe("30");
  });
  it("prefers analytics and keeps OAuth fallback explicit", () => {
    expect(upstoxMarketCredentialPolicy({ UPSTOX_ANALYTICS_TOKEN: "x" }).preferred).toBe("analytics");
    expect(upstoxMarketCredentialPolicy({}).preferred).toBe("missing");
    expect(upstoxMarketCredentialPolicy({ UPSTOX_ALLOW_OAUTH_MARKET_FALLBACK: "true" }).preferred).toBe("oauth-fallback");
  });
});
