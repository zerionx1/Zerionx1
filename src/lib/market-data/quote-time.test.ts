import { describe,expect,it } from "vitest";
import { providerQuoteTime,isRecentMarketEvent } from "./quote-time";
describe("provider timestamps",()=>{
 it("normalizes actual event time in seconds, milliseconds and ISO",()=>{const n=Date.parse("2026-01-01T00:00:00Z");expect(providerQuoteTime(n/1000)).toBe(n);expect(providerQuoteTime(n)).toBe(n);expect(providerQuoteTime("2026-01-01T00:00:00Z")).toBe(n)});
 it("never invents a timestamp for missing or future data",()=>{expect(providerQuoteTime(undefined)).toBeNull();expect(providerQuoteTime("invalid")).toBeNull();expect(providerQuoteTime(Date.now()+60000)).toBeNull();expect(isRecentMarketEvent(Date.now()-60000)).toBe(false)});
});
