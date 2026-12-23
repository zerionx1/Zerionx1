import { describe, expect, it, vi } from "vitest";
import { ForexResearchClient, parseResearchCandles, parseResearchTick } from "./research-client";
const now = Date.parse("2026-12-23T06:00:00Z");
const tick = { symbol: "XAUUSD", bid: 2000, ask: 2002, mid: 2001, timestamp: new Date(now - 1000).toISOString(), marketState: "open", stale: false };
describe("terminal-free indicative Forex research", () => {
  it("never produces an executable or live-quality quote", () => {
    expect(parseResearchTick(tick, "XAU/USD", now)).toMatchObject({ quality: "indicative", executable: false, price: 2001 });
  });
  it("preserves event time and marks stale or closed prices", () => {
    expect(parseResearchTick(tick, "XAUUSD", now + 30_000).quality).toBe("stale");
    expect(parseResearchTick({ ...tick, marketState: "closed" }, "XAUUSD", now).quality).toBe("stale");
  });
  it("rejects mismatched symbols, crossed prices, and future ticks", () => {
    expect(() => parseResearchTick(tick, "EURUSD", now)).toThrow();
    expect(() => parseResearchTick({ ...tick, ask: 1999 }, "XAUUSD", now)).toThrow();
    expect(() => parseResearchTick({ ...tick, timestamp: new Date(now + 5000).toISOString() }, "XAUUSD", now)).toThrow();
  });
  it("preserves incomplete candles without synthetic volume", () => {
    const bar = { openTime: new Date(now).toISOString(), open: 2000, high: 2003, low: 1999, close: 2002, isOpen: true };
    const series = { symbol: "XAUUSD", interval: "1m", bars: [bar] };
    expect(parseResearchCandles(series, "XAUUSD", "1m", now)[0]).toMatchObject({ complete: false, executable: false, quality: "indicative" });
    expect(() => parseResearchCandles({ ...series, bars: [bar, bar] }, "XAUUSD", "1m", now)).toThrow();
  });
  it("uses fixed read-only provider origin and rejects upstream failures", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 503 }));
    const client = new ForexResearchClient(fetcher as unknown as typeof fetch);
    await expect(client.quote("XAUUSD")).rejects.toThrow("503");
    expect(fetcher).toHaveBeenCalledWith("https://biquote.io/api/XAUUSD?allowStale=false", expect.objectContaining({ method: "GET" }));
    await expect(client.quote("../account")).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
