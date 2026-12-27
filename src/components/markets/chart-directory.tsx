"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { MarketBoard } from "@/components/mobile/home";
import { isRecentMarketEvent } from "@/lib/market-data/quote-time";
import type { MarketQuote } from "@/types/market";

const stocks =
  "RELIANCE TCS HDFCBANK INFY ICICIBANK SBIN BHARTIARTL ITC NTPC HCLTECH AXISBANK LT WIPRO TITAN KOTAKBANK TECHM MARUTI TATASTEEL SUNPHARMA BAJFINANCE".split(
    " ",
  );
const coins =
  "BTC ETH SOL BNB XRP ADA DOGE LINK DOT AVAX SUI TRX NEAR LTC BCH ATOM AAVE UNI XLM XAI"
    .split(" ")
    .map((x) => x + "/USDT");
export function ChartDirectory() {
  const [crypto, toggle] = useState(false),
    [quotes, set] = useState<MarketQuote[] | null>(null);
  useEffect(() => {
    const abort = new AbortController(),
      basket = crypto ? coins : stocks;
    let timer: number;
    set(null);
    async function update() {
      try {
        const r = await fetch(
          "/api/markets/quotes?symbols=" + encodeURIComponent(basket.join(",")),
          { signal: abort.signal, cache: "no-store" },
        );
        const b = await r.json();
        if (!abort.signal.aborted)
          set(
            r.ok && Array.isArray(b.data)
              ? b.data.filter(
                  (q: MarketQuote) =>
                    q.source === "provider" &&
                    basket.includes(q.symbol) &&
                    Number.isFinite(q.changePercent) &&
                    q.price > 0,
                )
              : [],
          );
      } catch {
        if (!abort.signal.aborted) set([]);
      }
      if (!abort.signal.aborted) timer = window.setTimeout(update, 15000);
    }
    void update();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [crypto]);
  return (
    <div className="zt-directory">
      <MarketBoard />
      <section className="z-card zt-movers">
        <header>
          <strong>Top movers</strong>
          <div className="z-mode">
            {["Stocks", "Crypto"].map((name, i) => (
              <button
                key={name}
                aria-pressed={Boolean(i) === crypto}
                onClick={() => toggle(Boolean(i))}
              >
                {name}
              </button>
            ))}
          </div>
        </header>
        <small>
          {crypto ? "20 USDT pairs · 24h" : "20 NSE stocks · Session"}
        </small>
        {!quotes ? (
          <p role="status">Loading prices…</p>
        ) : !quotes.length ? (
          <p>
            Prices unavailable.{" "}
            {crypto ? "Try again shortly." : "Check your Upstox login."}
          </p>
        ) : (
          [1, -1].map((d) => (
            <section key={d}>
              <h3>{d > 0 ? "Gainers" : "Losers"}</h3>
              {quotes
                .filter((q) => d * q.changePercent > 0)
                .sort((a, b) => d * (b.changePercent - a.changePercent))
                .slice(0, 5)
                .map((q) => (
                  <Link
                    key={q.instrumentId}
                    href={
                      "/dashboard/charts?" +
                      new URLSearchParams({
                        symbol: q.symbol,
                        instrument: q.instrumentId,
                      })
                    }
                  >
                    <strong>{q.symbol}</strong>
                    <span>
                      {q.price.toLocaleString("en-IN", {
                        maximumFractionDigits: 8,
                      })}
                      {q.delayed || !isRecentMarketEvent(q.timestamp) ? (
                        <small>Delayed</small>
                      ) : null}
                    </span>
                    <b data-loss={d < 0}>
                      {d > 0 ? "+" : ""}
                      {q.changePercent.toFixed(2)}%
                    </b>
                  </Link>
                ))}
              {!quotes.some((q) => d * q.changePercent > 0) && (
                <small>None in this list</small>
              )}
            </section>
          ))
        )}
      </section>
    </div>
  );
}
