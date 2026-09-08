"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LogOut, RefreshCw } from "lucide-react";

type ViewMode = "all" | "paper" | "live";
type ExitKind = "paper" | "upstox" | "mt5" | "coindcx" | "none";
type PositionRow = {
  id: string; mode: "paper" | "live"; broker: string; market: string; symbol: string; side: string;
  quantity: number; entry: number; mark: number; pnl: number; stopLoss?: number; target?: number;
  trailing?: string; exitKind: ExitKind; exitRef?: string; product?: string;
};

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const s = (v: unknown) => String(v ?? "");
const finite = (v: unknown) => Number.isFinite(Number(v));
function pnlOrCalculated(raw: unknown, mark: number, entry: number, signedQty: number) {
  return finite(raw) ? Number(raw) : mark > 0 && entry > 0 ? (mark - entry) * signedQty : 0;
}
function unwrap(value: unknown) {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    if (Array.isArray(row.positions)) return row.positions as Record<string, unknown>[];
    if (Array.isArray(row.data)) return row.data as Record<string, unknown>[];
  }
  return [] as Record<string, unknown>[];
}
function paperRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows.filter((r) => n(r.quantity) !== 0).map((r, i) => ({
    id: s(r.id) || `paper-${i}`, mode: "paper", broker: "Paper", market: s(r.market) || "Paper",
    symbol: s(r.symbol), side: n(r.quantity) >= 0 ? "LONG" : "SHORT", quantity: n(r.quantity),
    entry: n(r.averagePrice), mark: n(r.markPrice), pnl: pnlOrCalculated(r.unrealizedPnl, n(r.markPrice), n(r.averagePrice), n(r.quantity)),
    stopLoss: n(r.stopLoss) || undefined, target: n(r.targetPrice) || undefined, trailing: "Paper risk controls",
    exitKind: "paper", exitRef: s(r.id),
  }));
}
function upstoxRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows.filter((r) => n(r.quantity ?? r.net_quantity) !== 0).map((r, i) => {
    const q = n(r.quantity ?? r.net_quantity), instrument = s(r.instrument_token ?? r.instrument_key), entry = n(r.average_price ?? r.averagePrice ?? r.buy_price), mark = n(r.last_price ?? r.ltp ?? r.mark_price);
    return { id: instrument || `up-${i}`, mode: "live", broker: "Upstox", market: "India", symbol: s(r.trading_symbol ?? r.tradingsymbol ?? r.symbol), side: q >= 0 ? "LONG" : "SHORT", quantity: q, entry, mark, pnl: pnlOrCalculated(r.pnl ?? r.unrealised, mark, entry, q), stopLoss: n(r.stop_loss ?? r.stopLoss) || undefined, target: n(r.target ?? r.target_price) || undefined, trailing: "Broker managed", exitKind: instrument ? "upstox" : "none", exitRef: instrument || undefined, product: s(r.product) || "I" };
  });
}
function mt5Rows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows.map((r, i) => { const q = n(r.volume), signed = n(r.type) === 0 ? q : -q, ticket = s(r.ticket), entry = n(r.price_open), mark = n(r.price_current); return { id: ticket || `mt5-${i}`, mode: "live", broker: "Exness MT5", market: "Forex", symbol: s(r.symbol), side: signed >= 0 ? "LONG" : "SHORT", quantity: q, entry, mark, pnl: pnlOrCalculated(r.profit, mark, entry, signed), stopLoss: n(r.sl) || undefined, target: n(r.tp) || undefined, trailing: "Dynamic / MT5", exitKind: ticket ? "mt5" : "none", exitRef: ticket || undefined }; });
}
function coinFutureRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows.filter((r) => Math.abs(n(r.active_pos ?? r.quantity ?? r.position_size)) > 0).map((r, i) => { const signed = n(r.active_pos ?? r.quantity ?? r.position_size), q = Math.abs(signed), id = s(r.id ?? r.position_id), entry = n(r.avg_price ?? r.average_price ?? r.entry_price), mark = n(r.mark_price ?? r.current_price ?? r.ltp); return { id: id || `cdx-f-${i}`, mode: "live", broker: "CoinDCX", market: "Crypto Futures", symbol: s(r.pair ?? r.symbol ?? r.market), side: signed >= 0 ? "LONG" : "SHORT", quantity: q, entry, mark, pnl: pnlOrCalculated(r.unrealized_pnl ?? r.unrealised_pnl ?? r.pnl, mark, entry, signed), stopLoss: n(r.stop_loss_trigger ?? r.stop_loss_price ?? r.stop_loss) || undefined, target: n(r.take_profit_trigger ?? r.take_profit_price ?? r.take_profit) || undefined, trailing: "CoinDCX TPSL", exitKind: id ? "coindcx" : "none", exitRef: id || undefined }; });
}
function coinHoldingRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows.filter((r) => n(r.balance ?? r.available_balance ?? r.total_balance) > 0).slice(0, 100).map((r, i) => ({ id: `holding-${s(r.currency ?? r.symbol) || i}`, mode: "live", broker: "CoinDCX", market: "Crypto Wallet", symbol: s(r.currency ?? r.symbol), side: "HOLD", quantity: n(r.balance ?? r.available_balance ?? r.total_balance), entry: 0, mark: 0, pnl: 0, trailing: "—", exitKind: "none" }));
}

export function UnifiedPositionsCenter() {
  const [mode, setMode] = useState<ViewMode>("all");
  const [rows, setRows] = useState<PositionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [exitBusy, setExitBusy] = useState("");
  const [message, setMessage] = useState("");
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setBusy(true);
    try {
      await fetch("/api/live/reconcile", { method: "POST", cache: "no-store" }).catch(() => null);
      const [paper, upstox, coindcx, mt5] = await Promise.allSettled([
        fetch("/api/paper/positions", { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
        fetch("/api/live/account?broker=upstox", { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
        fetch("/api/live/account?broker=coindcx", { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
        fetch("/api/live/account?broker=exness-mt5", { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
      ]);
      const out: PositionRow[] = [];
      if (paper.status === "fulfilled" && paper.value.ok) out.push(...paperRows(unwrap(paper.value.body.data)));
      if (upstox.status === "fulfilled" && upstox.value.ok) out.push(...upstoxRows(unwrap(upstox.value.body.data?.positions)));
      if (coindcx.status === "fulfilled" && coindcx.value.ok) {
        out.push(...coinFutureRows(unwrap(coindcx.value.body.data?.futuresPositions)));
        const balances = coindcx.value.body.data?.balances;
        out.push(...coinHoldingRows(unwrap(balances)));
      }
      if (mt5.status === "fulfilled" && mt5.value.ok) out.push(...mt5Rows(unwrap(mt5.value.body.data?.positions)));
      setRows(out);
      setSyncedAt(new Date());
      setMessage(out.length ? "" : "No open paper or connected live positions right now.");
    } finally {
      if (manual) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => { if (!document.hidden) void load(false); }, 5000);
    const onVisible = () => { if (!document.hidden) void load(false); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  const visible = useMemo(() => rows.filter((r) => mode === "all" || r.mode === mode), [rows, mode]);
  const paperPnl = rows.filter((r) => r.mode === "paper").reduce((a, b) => a + b.pnl, 0);
  const livePnl = rows.filter((r) => r.mode === "live").reduce((a, b) => a + b.pnl, 0);

  async function exitPosition(row: PositionRow) {
    if (row.exitKind === "none" || exitBusy) return;
    if (!window.confirm(row.mode === "paper" ? `Exit paper ${row.symbol} now?` : `Exit REAL ${row.broker} ${row.symbol} now?`)) return;
    const key = `${row.mode}-${row.broker}-${row.id}`;
    setExitBusy(key); setMessage("");
    try {
      let response: Response;
      if (row.exitKind === "paper") response = await fetch("/api/paper/positions/close", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ positionId: row.exitRef || row.id }) });
      else if (row.exitKind === "upstox") response = await fetch("/api/live/positions/exit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ broker: "upstox", instrumentToken: row.exitRef, quantity: row.quantity, product: row.product || "I" }) });
      else if (row.exitKind === "coindcx") response = await fetch("/api/live/positions/exit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ broker: "coindcx", positionId: row.exitRef }) });
      else response = await fetch("/api/live/positions/exit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ broker: "exness-mt5", ticket: Number(row.exitRef), volume: Math.abs(row.quantity) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? "Position exit failed");
      setMessage(`${row.symbol} exit request completed. Syncing…`);
      await load(false);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Position exit failed"); }
    finally { setExitBusy(""); }
  }

  return <div className="space-y-5 zx-positions-center">
    <section className="zx-position-summary x1-luxury-panel">
      <div className="x1-panel-heading"><div><span className="x1-kicker">UNIFIED EXPOSURE</span><h3>{rows.filter((r) => r.market !== "Crypto Wallet").length} open positions</h3><small className="zx-position-auto">Auto-refresh every 5 seconds{syncedAt ? ` · last sync ${syncedAt.toLocaleTimeString()}` : ""}</small></div></div>
      <div className="x1-summary-list"><div><span>Paper P&amp;L</span><strong>{paperPnl >= 0 ? "+" : ""}{paperPnl.toFixed(2)}</strong></div><div><span>Live P&amp;L</span><strong>{livePnl >= 0 ? "+" : ""}{livePnl.toFixed(2)}</strong></div><div><span>Live brokers</span><strong>{new Set(rows.filter((r) => r.mode === "live" && r.market !== "Crypto Wallet").map((r) => r.broker)).size}</strong></div></div>
    </section>
    <section className="x1-luxury-panel">
      <div className="zx-position-toolbar"><div className="zx-position-tabs">{(["all", "paper", "live"] as const).map((v) => <button key={v} className={mode === v ? "is-active" : ""} onClick={() => setMode(v)}>{v === "all" ? "All" : v === "paper" ? "Paper" : "Real"}</button>)}</div><button className="zx-secondary-action" onClick={() => void load(true)} disabled={busy}><RefreshCw className="mr-2 h-4 w-4" />{busy ? "Syncing…" : "Sync now"}</button></div>
      {message ? <div className="zx-agent-message">{message}</div> : null}
      <div className="zx-position-grid">{visible.map((row) => { const key = `${row.mode}-${row.broker}-${row.id}`, canExit = row.exitKind !== "none"; return <article className="zx-position-card" key={key}><div className="zx-position-card__top"><div><strong>{row.symbol || "Unknown"}</strong><div className="zx-position-meta"><span className="data-badge">{row.mode === "paper" ? "PAPER" : "REAL"}</span><span>{row.broker}</span><span>{row.market}</span><span>{row.side}</span></div></div><strong data-tone={row.pnl >= 0 ? "profit" : "loss"}>{row.pnl >= 0 ? "+" : ""}{row.pnl.toFixed(2)}</strong></div><div className="zx-position-metrics"><div><small>Quantity</small><strong>{row.quantity}</strong></div><div><small>Entry</small><strong>{row.entry || "—"}</strong></div><div><small>Current</small><strong>{row.mark || "—"}</strong></div><div><small>SL / Target</small><strong>{row.stopLoss ?? "—"} / {row.target ?? "—"}</strong></div></div><div className="zx-position-actions">{canExit ? <button type="button" className="zx-position-exit" disabled={exitBusy === key} onClick={() => void exitPosition(row)}><LogOut className="h-4 w-4" />{exitBusy === key ? "Exiting…" : row.mode === "paper" ? "Exit paper position" : "Exit real position"}</button> : <small>{row.market === "Crypto Wallet" ? "Wallet holding; use CoinDCX spot trading to sell it." : "Provider did not return a safe exit reference."}</small>}</div></article>; })}</div>
      {!visible.length ? <div className="zx-position-empty">{message || "No positions in this view."}</div> : null}
    </section>
  </div>;
}
