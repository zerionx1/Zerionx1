import fs from "node:fs";
import { describe, expect, it } from "vitest";

describe("Upstox credential separation contract", () => {
  const source = fs.readFileSync("src/lib/brokers/upstox-client.ts", "utf8");
  it("uses market scope for provider reads", () => {
    expect(source).toContain('marketV2Get(`/instruments/search');
    expect(source).toContain('UPSTOX_ANALYTICS_TOKEN');
  });
  it("keeps account/trading writes on user OAuth scope", () => {
    expect(source).toContain('"/order/place"');
    expect(source).toContain('"account",\n      "AUTH"');
    expect(source).not.toContain('UPSTOX_ANALYTICS_TOKEN?.trim() ?? ""');
  });
});
