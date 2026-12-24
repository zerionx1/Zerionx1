import { describe, expect, it } from "vitest";
import { isRealMt5Account, reportedNumber } from "./position-display";
describe("position display safety", () => {
  it("does not coerce missing broker P&L to zero", () => {
    for (const value of [null, undefined, "", " ", false, {}, Infinity, "NaN"]) expect(reportedNumber(value)).toBeNull();
    expect(reportedNumber("0")).toBe(0);
    expect(reportedNumber(-12.5)).toBe(-12.5);
  });
  it("never represents MT5 demo or unknown accounts as live", () => {
    expect(isRealMt5Account("real")).toBe(true);
    for (const value of ["demo", undefined, null, "live"]) expect(isRealMt5Account(value)).toBe(false);
  });
});
