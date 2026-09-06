"use client";

import { useCallback, useEffect, useState } from "react";

type Health = Record<string, { status?: string; configured?: boolean; error?: { category?: string; message?: string }; selectedMarketCredential?: string }>;

export function IndianProviderHealthStrip() {
  const [data, setData] = useState<Health | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/markets/provider-health", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Provider health unavailable");
      setData(body.data ?? null);
      setError("");
    } catch (value) {
      setError(value instanceof Error ? value.message : "Provider health unavailable");
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (error) return <div className="zx-error-banner">PROVIDER HEALTH · {error}</div>;
  if (!data) return null;
  const rows = [
    ["TOKEN", data.analyticsToken],
    ["SEARCH", data.instrumentSearch],
    ["QUOTE", data.quote],
    ["CANDLES", data.historicalCandles],
    ["WEBSOCKET", data.realtimeFeed],
    ["OPTIONS", data.optionChain],
  ] as const;
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      {rows.map(([label, state]) => {
        const status = String(state?.status ?? "unknown").toUpperCase();
        const title = state?.error?.message ?? `${label}: ${status}`;
        return <span key={label} className="status-pill" title={title}>{label} · {status}</span>;
      })}
    </div>
  );
}
