"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, Bitcoin, Landmark, RefreshCw, WalletCards } from "lucide-react";
import { liveAccountMetrics, type DisplayBroker } from "@/lib/dashboard/live-account-display";

const brokers = [
  { id: "upstox", label: "Indian markets", provider: "Upstox", icon: Landmark },
  { id: "coindcx", label: "Crypto", provider: "CoinDCX", icon: Bitcoin },
  { id: "exness-mt5", label: "Forex", provider: "Exness MT5", icon: WalletCards },
] as const;

export function LiveTradingCommandCenter({ compact = false }: { compact?: boolean }) {
  const [broker, setBroker] = useState<DisplayBroker>("upstox");
  const [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<{ broker: DisplayBroker; refresh: number; data: unknown; time: string; error: string } | null>(null);
  const current = snapshot?.broker === broker && snapshot.refresh === refresh ? snapshot : null;
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/live/account?broker=" + broker, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error("Broker unavailable");
        if (!controller.signal.aborted) setSnapshot({ broker, refresh, data: body.data, time: new Date().toISOString(), error: "" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshot({ broker, refresh, data: null, time: "", error: "Connected account data unavailable. Verify the broker connection and retry." });
      });
    return () => controller.abort();
  }, [broker, refresh]);

  const summary = current && !current.error ? liveAccountMetrics(broker, current.data) : null;
  const selected = brokers.find(item => item.id === broker);
  if(compact)return <section className="z-card z-live-summary">
    <div className="z-row"><h2>Real account</h2>
      <button className="z-icon" aria-label="Refresh account" disabled={!current} onClick={()=>setRefresh(v=>v+1)}><RefreshCw size={18} className={!current?"animate-spin":""}/></button>
    </div>
    <div className="z-brokers" role="group" aria-label="Live broker selection">
      {brokers.map(({id,provider,icon:Icon})=><button key={id} type="button" aria-pressed={broker===id} onClick={()=>{if(id!==broker){setSnapshot(null);setBroker(id)}}}>
        <Icon size={20}/><strong>{id==="upstox"?"India":id==="coindcx"?"Crypto":"Forex"}</strong><small>{provider}</small>
      </button>)}
    </div>
    <div role="status" className="z-account-state">
      {!current?"Checking "+selected?.provider+"…":current.error?<><strong>{selected?.provider} data unavailable</strong><p>Check your connection in Brokers, then refresh.</p></>:summary?.message}
      {!!summary?.metrics.length&&<dl>{summary.metrics.map(m=><div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>)}</dl>}
      {current?.time&&<small>Updated {new Date(current.time).toLocaleTimeString()}</small>}
    </div>
    <div className="z-actions"><Link className="z-solid" href="/dashboard/brokers">Brokers</Link><Link className="z-solid" href="/dashboard/positions?mode=live">Positions</Link></div>
  </section>;
  return <div className="space-y-5">
    {!compact && <section className="zx-command-hero"><div><p className="eyebrow">Live trading command center</p><h1>Connected accounts</h1><p>Broker accounts are separate from simulated trading.</p></div><div className="zx-command-orb"><Activity/></div></section>}
    <section className="grid gap-3 sm:grid-cols-3" aria-label="Live broker selection">
      {brokers.map(({id,label,provider,icon:Icon})=><button key={id} type="button" aria-pressed={broker===id} onClick={()=>{if(id!==broker){setSnapshot(null);setBroker(id);}}} className="x1-metric-card text-left"><Icon aria-hidden="true"/><strong>{label}</strong><small>{provider}{broker===id?" · selected":""}</small></button>)}
    </section>
    <section className="x1-luxury-panel space-y-4">
      <div className="x1-panel-heading"><div><p className="eyebrow">{selected?.provider}</p><h2>Live account state</h2></div><button className="zx-secondary-action" type="button" onClick={()=>setRefresh(value=>value+1)} disabled={!current}><RefreshCw className="mr-2 h-4 w-4"/>{current?"Sync now":"Syncing…"}</button></div>
      {!current && <p role="status">Loading broker account…</p>}
      {current?.error && <p role="status">{current.error}</p>}
      {summary?.message && <p role="status">{summary.message}</p>}
      {!!summary?.metrics.length && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{summary.metrics.map(metric=><article className="x1-metric-card" key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong><small>Broker-reported</small></article>)}</div>}
      {current?.time && <p className="text-sm">Last verified response: {new Date(current.time).toLocaleTimeString()}</p>}
      <div className="flex flex-wrap gap-2"><Link className="zx-secondary-action" href="/dashboard/positions?mode=live">Live positions</Link><Link className="zx-secondary-action" href="/dashboard/brokers">Manage broker connections</Link>{broker==="exness-mt5"&&<Link className="zx-secondary-action" href="/dashboard/markets/forex">Forex research</Link>}</div>
    </section>
  </div>;
}
