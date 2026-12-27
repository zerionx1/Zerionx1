import { expect, it } from "vitest";
import { changeScope, validChoice } from "./indicator-scope";
it("keeps same-symbol broker IDs independent and removes only the selected chart", () => {
  const a = changeScope([], "ema", "spot:XAI", false);
  const b = changeScope(a, "ema", "future:XAI", false);
  expect(changeScope(b, "ema", "future:XAI", false)).toEqual(a);
  expect(a.every(validChoice)).toBe(true);
  expect(validChoice({ chart: "", name: "other" })).toBe(false);
});
it("promotes to all charts without double plotting and preserves unrelated entries", () => {
  const a = changeScope([], "rsi", "BTC", false);
  const b = changeScope(
    changeScope(a, "ema", "ETH", false),
    "ema",
    "BTC",
    true,
  );
  expect(b).toEqual([...a, { name: "ema", chart: "" }]);
  expect(changeScope(b, "ema", "ETH", true)).toEqual(a);
});
