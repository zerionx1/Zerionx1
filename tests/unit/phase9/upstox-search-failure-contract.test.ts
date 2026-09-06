import fs from "node:fs";
import { describe, expect, it } from "vitest";

describe("Indian search provider failure contract", () => {
  const source = fs.readFileSync("src/app/api/markets/search/route.ts", "utf8");
  const india = source.slice(source.indexOf("async function india"), source.indexOf("async function crypto"));
  it("does not silently turn Upstox search exceptions into an empty success", () => {
    expect(india).toContain("sanitizedUpstoxError(error)");
    expect(india).not.toContain("catch { return []");
  });
});
