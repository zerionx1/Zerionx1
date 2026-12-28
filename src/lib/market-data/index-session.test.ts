import { expect, it, vi } from "vitest";
import { indexWindow, indexSessionOpen } from "./index-session";
const noon = Date.parse("2026-12-28T12:00:00+05:30");
const status = {
  status: "success",
  data: {
    exchange: "NSE",
    status: "NORMAL_OPEN",
    last_updated: noon - 7200000,
  },
};
it("rejects the overnight BANKNIFTY snapshot before asking for quotes", async () => {
  const read = vi.fn(async () => status);
  expect(await indexSessionOpen(read, Date.parse("2026-12-28T18:41:39Z"))).toBe(
    false,
  );
  expect(read).not.toHaveBeenCalled();
});
it("uses the conservative weekday index window", () => {
  expect(indexWindow(Date.parse("2026-12-28T09:15:00+05:30"))).toBe(true);
  expect(indexWindow(Date.parse("2026-12-28T15:30:00+05:30"))).toBe(false);
  expect(indexWindow(Date.parse("2026-12-27T11:30:00+05:30"))).toBe(false);
});
it("requires a positive same-session response", async () => {
  expect(await indexSessionOpen(async () => status, noon)).toBe(true);
  for (const data of [
    { status: "NORMAL_CLOSE" },
    { exchange: "BSE" },
    { last_updated: noon - 86400000 },
  ]) {
    expect(
      await indexSessionOpen(
        async () => ({ ...status, data: { ...status.data, ...data } }),
        noon,
      ),
    ).toBe(false);
  }
  expect(
    await indexSessionOpen(async () => {
      throw Error("offline");
    }, noon),
  ).toBe(false);
});
