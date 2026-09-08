"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, RefreshCw, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { DevelopingSetupList } from "@/components/notifications/developing-setup-list";
import { directionOf, displayNumber, isOpportunityExpired } from "@/lib/notifications/opportunity-display";

type Row = {
  id: string; opportunity_id?: string | null; title: string; body: string; priority: string;
  read_at?: string | null; created_at: string; event_data?: Record<string, unknown> | null;
};
type TradeMode = "paper" | "live";

export function AgentOpportunityInbox() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [clock, setClock] = useState(Date.now());
  const [mode, setMode] = useState<TradeMode>("paper");
  const [autoTrailing, setAutoTrailing] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications/inbox", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? "Notification inbox unavailable");
      setRows(body.data?.notifications ?? []); setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Notification inbox unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
    const saved = localStorage.getItem("zerion-opportunity-mode"); if (saved === "live") setMode("live");
    setAutoTrailing(localStorage.getItem("zerion-auto-trailing") === "on");
    const poll = window.setInterval(() => { if (!document.hidden) void load(); }, 5000);
    const visible = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", visible);
    return () => { window.clearInterval(poll); document.removeEventListener("visibilitychange", visible); };
  }, [load]);
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer); }, []);

  const visible = useMemo(() => rows
    .filter((row) => row.opportunity_id && !isOpportunityExpired(row.event_data ?? {}, clock))
    .slice(0, 18), [rows, clock]);

  function chooseMode(value: TradeMode) { setMode(value); localStorage.setItem("zerion-opportunity-mode", value); }

  async function submit(row: Row, riskOverrideConfirmed: boolean) {
    if (!row.opportunity_id) return false;
    const quantity = Number(quantities[row.id] ?? "1");
    if (!Number.isFinite(quantity) || quantity <= 0) { setMessage("Enter a valid quantity greater than zero."); return false; }
    // System execution intentionally sends NO SL/target overrides. The backend also ignores overrides.
    const response = await fetch(`/api/agents/opportunities/${encodeURIComponent(row.opportunity_id)}/approve`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmed: true, mode, quantity, autoTrailing, riskOverrideConfirmed }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.status === 409 && body.error?.code === "RISK_CONFIRMATION_REQUIRED") {
      if (!window.confirm(`${body.error?.message ?? "Risk confirmation required"}\n\nQuantity ${quantity}. Continue?`)) {
        setMessage("Trade not executed."); return false;
      }
      return submit(row, true);
    }
    setMessage(response.ok ? body.data?.message ?? "Trade executed." : body.error?.message ?? "Execution failed.");
    if (!response.ok) return false;
    await fetch("/api/notifications/inbox", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: row.id }) }).catch(() => {});
    window.location.href = "/dashboard/positions";
    return true;
  }

  async function approve(row: Row) {
    if (!row.opportunity_id) return;
    const data = row.event_data ?? {};
    if (isOpportunityExpired(data, Date.now())) { setMessage("This setup is no longer active."); void load(); return; }
    const quantity = Number(quantities[row.id] ?? "1");
    if (!Number.isFinite(quantity) || quantity <= 0) { setMessage("Enter a valid quantity."); return; }
    const symbol = String(data.symbol ?? row.title), side = directionOf(data) || "TRADE";
    const generated = `Entry ${displayNumber(data.entry)} · Zerion SL ${displayNumber(data.stopLoss ?? data.sl)} · Zerion target ${displayNumber(data.target ?? data.takeProfit ?? data.tp)} · R:R 1:${displayNumber(data.riskReward ?? data.rr)}`;
    if (!window.confirm(`Approve ${mode.toUpperCase()} ${side} ${symbol}?\n\nQuantity ${quantity}\n${generated}\n\nSystem SL/target are locked and will be executed exactly as generated.`)) return;
    setBusy(row.id); setMessage("");
    try { await submit(row, false); } finally { setBusy(""); }
  }

  return <section className="x1-menu-group zx-agent-inbox">
    <div className="x1-panel-heading">
      <div><span className="x1-kicker">ZERION SYSTEM INTELLIGENCE</span><h3>Zerion-generated exact 1:3 trade setups</h3><p>These are system trades, not manual trades. Entry, stop loss and target are generated by Zerion and locked. You choose Paper/Real, quantity and whether to approve.</p></div>
      <div className="zx-agent-controls"><div className="zx-trade-mode"><button className={mode === "paper" ? "is-active" : ""} onClick={() => chooseMode("paper")}>Paper</button><button className={mode === "live" ? "is-active" : ""} onClick={() => chooseMode("live")}>Real</button></div><label className="zx-auto-trailing-control"><input type="checkbox" checked={autoTrailing} onChange={(event) => { setAutoTrailing(event.target.checked); localStorage.setItem("zerion-auto-trailing", event.target.checked ? "on" : "off"); }} />Auto trailing</label><button className="zx-secondary-action" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</button></div>
    </div>
    {message ? <div className="zx-agent-message">{message}</div> : null}
    {loadError ? <div className="zx-agent-message"><ShieldAlert className="mr-2 inline h-4 w-4" />{loadError} <button onClick={() => void load()}>Retry</button></div> : null}
    <div className="zx-agent-notification-list">{visible.map((row) => {
      const data = row.event_data ?? {}, side = directionOf(data), expired = isOpportunityExpired(data, clock);
      const Icon = side === "SELL" || side === "SHORT" ? TrendingDown : TrendingUp;
      return <article key={row.id} className={`zx-agent-notification ${expired ? "is-expired" : ""}`}>
        <div className="zx-agent-notification__icon"><Icon /></div>
        <div className="zx-agent-notification__body">
          <div className="zx-agent-notification__title"><strong>{row.title}</strong><span className="data-badge">{row.priority}</span></div><p>{row.body}</p>
          <div className="zx-trade-plan-title">{String(side || "TRADE")} {String(data.symbol ?? "")} · {displayNumber(data.entry)}</div>
          <div className="zx-trade-grid">
            <div><small>Entry · locked</small><strong>{displayNumber(data.entry)}</strong></div>
            <div><small>Zerion stop loss · locked</small><strong>{displayNumber(data.stopLoss ?? data.sl)}</strong></div>
            <div><small>Zerion target · locked</small><strong>{displayNumber(data.target ?? data.takeProfit ?? data.tp)}</strong></div>
            <div><small>System R:R</small><strong>1:{displayNumber(data.riskReward ?? data.rr)}</strong></div>
            <div><small>Quality</small><strong>{displayNumber(data.qualityScore)}/100</strong></div>
            <div><small>Probability</small><strong>{data.probabilityState === "calibrated" ? `${displayNumber(data.probability)}%` : `Collecting · n=${displayNumber(data.probabilitySample)}`}</strong></div>
            <div><small>Support</small><strong>{displayNumber(data.support)}</strong></div><div><small>Resistance</small><strong>{displayNumber(data.resistance)}</strong></div>
          </div>
          <div className="zx-opportunity-basis"><small>Strategy</small><strong>{String(data.strategy ?? "Zerion multi-factor structure + momentum")}</strong>{Array.isArray(data.basis) ? <p>{data.basis.map(String).join(" · ")}</p> : null}</div>
          <label className="zx-quantity-control"><span>Quantity</span><input type="number" min="0.000001" step="any" value={quantities[row.id] ?? "1"} onChange={(event) => setQuantities((value) => ({ ...value, [row.id]: event.target.value }))} /></label>
          <div className={`zx-expiry ${expired ? "is-expired" : ""}`}>{expired ? <ShieldAlert className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}{expired ? "Target/stop/structure closed" : "Active structure · continuously revalidated · risk levels locked"}</div>
        </div>
        <div className="zx-agent-notification__actions"><button className="zx-primary-action" disabled={expired || busy === row.id} onClick={() => void approve(row)}><CheckCircle2 className="mr-2 h-4 w-4" />{expired ? "Closed" : busy === row.id ? "Executing…" : `Approve ${mode}`}</button></div>
      </article>;
    })}</div>
    {!visible.length && !loadError ? <div className="zx-position-empty">No active Zerion exact 1:3 system setup right now.</div> : null}
    <DevelopingSetupList />
  </section>;
}
