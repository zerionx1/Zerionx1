import { describe, expect, it } from "vitest";
import { boundedSignalValidityMinutes } from "@/lib/agents/signal-policy";

describe("scanner lifecycle", () => {
  it("preserves short-lived signal validity instead of forcing three hours", () => {
    expect(boundedSignalValidityMinutes(15)).toBe(15);
    expect(boundedSignalValidityMinutes(22)).toBe(22);
    expect(boundedSignalValidityMinutes(30)).toBe(30);
  });
  it("bounds broken configuration safely", () => {
    expect(boundedSignalValidityMinutes(0)).toBe(3);
    expect(boundedSignalValidityMinutes(9999)).toBe(180);
  });
});
