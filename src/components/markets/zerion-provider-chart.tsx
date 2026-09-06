"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { ZerionProChart, type ChartPriceLine } from "@/components/charts/zerion-pro-chart";
import { useZerionFeedStatus, useZerionMarketStream, type ZerionLiveQuote } from "@/hooks/use-zerion-market-stream";
import { mergeLiveQuoteIntoCandles } from "@/lib/market-data/live-candle-builder";
import type { Candle, MarketInstrument, Timeframe } from "@/types/market";

function providerBacked(instrument: MarketInstrument | null) {
  if (!instrument) return false;
  if (instrument.market.startsWith("indian-") || instrument.market === "commodity" || instrument.market === "etf") {
    return instrument.id.startsWith("upstox:") && instrument.providerAvailability !== "unavailable";
  }
  return instrument.id.startsWith("coindcx:") || instrument.id.startsWith("coindcx-futures:") || instrument.market === "forex";
}

export function ZerionProviderChart({ instrument, symbol, timeframe, height = 700, priceLines = [], onExitPriceLine, exitBusyId = "" }: {
  instrument: MarketInstrument | null;
  symbol: string;
  timeframe: Timeframe;
  height?: number;
  priceLines?: ChartPriceLine[];
  onExitPriceLine?: (line: ChartPriceLine) => void;
  exitBusyId?: string;
}) {
  const [resolved, setResolved] = useState<MarketInstrument | null>(providerBacked(instrument) ? instrument : null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [message, setMessage] = useState("Resolving provider instrument…");
  const [loading, setLoading] = useState(false);
  const feed = useZerionFeedStatus();

  useEffect(() => setResolved(providerBacked(instrument) ? instrument : null), [instrument]);

  const resolve = useCallback(async () => {
    if (resolved && providerBacked(resolved)) return resolved;
    const response = await fetch(`/api/markets/search?q=${encodeURIComponent(symbol)}`, { cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error?.message ?? "Provider instrument search failed");
    const rows = (body.data ?? []) as MarketInstrument[];
    const selected = rows.find((row) => providerBacked(row));
    if (!selected) {
      const unavailable = rows.find((row) => row.providerAvailability === "unavailable");
      const reason = unavailable?.providerError?.message;
      throw new Error(reason || `No provider-backed instrument found for ${symbol}`);
    }
    setResolved(selected);
    return selected;
  }, [resolved, symbol]);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const selected = await resolve();
      const response = await fetch(`/api/markets/${encodeURIComponent(selected.id)}/candles?timeframe=${encodeURIComponent(timeframe)}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? "Historical candles unavailable");
      const next = (body.data?.candles ?? []) as Candle[];
      if (!next.length) throw new Error("Provider returned no historical candles");
      setCandles(next);
      setMessage(`${body.data?.provider ?? "provider"} · ${next.length} historical candles${body.data?.cached ? " · cached real provider data" : ""}${body.data?.warning ? ` · ${body.data.warning}` : ""}`);
    } catch (error) {
      setCandles([]);
      setMessage(error instanceof Error ? error.message : "Chart unavailable");
    } finally {
      setLoading(false);
    }
  }, [resolve, timeframe]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);
  const keys = useMemo(() => (resolved ? [resolved.id, resolved.symbol] : []), [resolved]);
  const quotes = useZerionMarketStream(keys);
  const live = resolved ? quotes[resolved.id.toUpperCase()] ?? quotes[resolved.symbol.toUpperCase()] : undefined;
  useEffect(() => { if (live) setCandles((current) => mergeLiveQuoteIntoCandles(current, live, timeframe)); }, [live, timeframe]);

  useEffect(() => {
    if (!resolved || !candles.length) return;
    let stopped = false;
    const poll = async () => {
      try {
        const response = await fetch(`/api/markets/${encodeURIComponent(resolved.id)}/quote`, { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!stopped && response.ok && Number(body.data?.price) > 0) {
          setCandles((current) => mergeLiveQuoteIntoCandles(current, body.data as ZerionLiveQuote, timeframe));
        }
      } catch {}
    };
    void poll();
    const timer = window.setInterval(() => { if (!document.hidden) void poll(); }, 3000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [candles.length, resolved, timeframe]);

  const autoStructureLines = useMemo<ChartPriceLine[]>(() => {
    if (candles.length < 8) return [];
    const window = candles.slice(-Math.min(80, candles.length));
    const support = Math.min(...window.map((c) => c.low));
    const resistance = Math.max(...window.map((c) => c.high));
    const lines: ChartPriceLine[] = [];
    if (!priceLines.some((line) => line.kind === "support")) lines.push({ id: "auto-support", price: support, label: "Auto support", kind: "support" });
    if (!priceLines.some((line) => line.kind === "resistance")) lines.push({ id: "auto-resistance", price: resistance, label: "Auto resistance", kind: "resistance" });
    return lines;
  }, [candles, priceLines]);
  const mergedPriceLines = useMemo(() => [...priceLines, ...autoStructureLines], [autoStructureLines, priceLines]);

  if (!candles.length) return <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-[#E6D8C3] bg-[#2F2A25]"><div className="max-w-xl text-center text-sm text-[#F7F4ED]">{loading ? <LoaderCircle className="mx-auto mb-3 h-6 w-6 animate-spin" /> : <RefreshCw className="mx-auto mb-3 h-6 w-6" />}<p>{message}</p><p className="mt-2 text-xs opacity-70">No sample or fabricated candles are used. Fix the provider status shown above and retry.</p><button className="zx-secondary-action mt-4 bg-[#F7F4ED] text-[#2F2A25]" onClick={() => void loadHistory()}><RefreshCw className="mr-2 h-4 w-4" />Retry provider</button></div></div>;

  const freshness = live ? "WS LIVE" : feed.transportOpen ? "WS CONNECTED · REST MARK" : "REST FALLBACK";
  return <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#2F2A25]"><span>{resolved?.exchange} · {resolved?.symbol} · {message}</span><span className="status-pill">{freshness}</span><button className="zx-secondary-action" disabled={loading} onClick={() => void loadHistory()}><RefreshCw className="mr-2 h-4 w-4" />{loading ? "Refreshing…" : "Refresh history"}</button></div><ZerionProChart candles={candles} symbol={resolved?.symbol ?? symbol} timeframe={timeframe} livePrice={live?.price ?? candles.at(-1)?.close ?? null} priceLines={mergedPriceLines} instrumentId={resolved?.id ?? symbol} height={height} onExitPriceLine={onExitPriceLine} exitBusyId={exitBusyId} /></div>;
}
