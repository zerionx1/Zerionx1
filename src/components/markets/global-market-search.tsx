"use client";

import { LoaderCircle, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { belongsToWorkspace, marketSuggestions, workspaceInstrumentHref, type MarketWorkspace } from "@/lib/market/workspace-search";
import type { MarketInstrument, MarketKind } from "@/types/market";

const groups: [MarketWorkspace, string][] = [["india", "Indian market"], ["forex", "Forex"], ["crypto", "Crypto"]];
const indianFilters: [string, MarketKind | ""][] = [["All India", ""], ["Equities", "indian-equity"], ["Indices", "indian-index"], ["Futures", "indian-futures"], ["Options", "indian-options"], ["Commodities", "commodity"]];
const providerFor = (row: MarketInstrument) => row.id.startsWith("upstox:") ? "Upstox" : row.id.startsWith("forex:") ? "MT5" : "CoinDCX";

export function GlobalMarketSearch({ onAdd, scope }: { scope?:MarketWorkspace; onAdd?: (instrument: MarketInstrument) => void }) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<MarketWorkspace>(scope??"india");
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState<MarketKind | "">("");
  const [rows, setRows] = useState<MarketInstrument[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (!query.trim()) { setRows([]); setLoading(false); return; }
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ q: query, workspace });
        if (workspace === "india" && market) params.set("market", market);
        const response = await fetch("/api/markets/search?" + params, { signal: controller.signal, cache: "no-store" });
        const body = await response.json() as { data?: MarketInstrument[]; error?: { message?: string } };
        if (!response.ok) throw new Error(body.error?.message || "Search unavailable.");
        if (!controller.signal.aborted) setRows((body.data ?? []).filter(row => belongsToWorkspace(row, workspace)));
      } catch (cause) {
        if (!controller.signal.aborted) { setRows([]); setError(cause instanceof Error ? cause.message : "Search unavailable."); }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, market, workspace]);

  function search(value: string) { if (value === query) return; setRows([]); setError(""); setLoading(Boolean(value.trim())); setQuery(value); }
  return <section className="x1-luxury-panel space-y-3 p-4">
    {!scope&&<div className="flex flex-wrap gap-2" aria-label="Market selection">
      {groups.map(([value,label]) => <button type="button" key={value} aria-pressed={workspace === value} className={"luxury-filter " + (workspace === value ? "luxury-filter--active" : "")} onClick={() => {
        if (value === workspace) return;
        setWorkspace(value); setMarket(""); setRows([]); setError(""); setLoading(false); setQuery("");
      }}>{label}</button>)}
    </div>}
    <label className="flex items-center gap-3 rounded-2xl border px-4">
      <Search className="h-5 w-5" aria-hidden="true" />
      <input aria-label={"Search " + workspace + " instruments"} value={query} onChange={event => search(event.target.value)} placeholder={workspace === "india" ? "Search NIFTY 50, BANKNIFTY, TCS…" : workspace === "forex" ? "Search EUR/USD, GBP/USD…" : "Search BTC, ETH, SOL…"} className="h-14 min-w-0 flex-1 bg-transparent outline-none"/>
      {loading && <LoaderCircle className="h-5 w-5 animate-spin" aria-label="Searching"/>}
    </label>
    <div className="flex flex-wrap gap-2" aria-label="Popular instruments">
      {marketSuggestions[workspace].map(symbol => <button key={symbol} type="button" className="zx-secondary-action" onClick={() => { if (market) { setMarket(""); setRows([]); setError(""); setLoading(true); } search(symbol); }}>{symbol}</button>)}
    </div>
    {workspace === "india" && <div className="flex flex-wrap gap-2" aria-label="Indian market segments">{indianFilters.map(([label,value]) => <button key={label} type="button" aria-pressed={market === value} className={"luxury-filter " + (market === value ? "luxury-filter--active" : "")} onClick={() => { if (market !== value) { setRows([]); setError(""); setLoading(Boolean(query.trim())); setMarket(value); } }}>{label}</button>)}</div>}
    {workspace === "forex" && <p className="text-sm">Search the connected MT5 catalogue. Choose the exact symbol including its broker suffix.</p>}
    {error && <p role="status" className="text-sm">{error}</p>}
    {!!query.trim() && <div className="grid max-h-[430px] gap-2 overflow-y-auto sm:grid-cols-2">
      {rows.map(row => <button key={row.id + row.symbol} type="button" onClick={() => onAdd && row.market !== "forex" ? onAdd(row) : router.push(workspaceInstrumentHref(row))} className="x1-metric-card flex items-center justify-between gap-3 text-left">
        <span className="min-w-0"><strong className="block truncate">{row.symbol}</strong><span className="block truncate text-xs">{row.displayName}</span><small>{row.market.replaceAll("-", " ")}</small></span><small>{providerFor(row)}</small>
      </button>)}
      {!loading && !error && !rows.length && <p role="status">No matching instrument from the selected market.</p>}
    </div>}
  </section>;
}
