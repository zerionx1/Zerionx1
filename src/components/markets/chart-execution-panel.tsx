"use client";

import Link from "next/link";
import { ShieldCheck, TriangleAlert, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { readTradingContext, writeTradingContext } from "@/lib/dashboard/trading-context";
import type { MarketInstrument } from "@/types/market";

type Suggestion = { direction?: string; entry?: number; stopLoss?: number; target?: number; confidence?: number; strategy?: string; reason?: string };
type Props = { instrument: MarketInstrument | null; markPrice: number | null; suggestion?: Suggestion };
type Mode = "paper" | "live";
type Side = "buy" | "sell";

const valid = (value: string) => Number.isFinite(Number(value)) && Number(value) > 0;
const textNumber = (value: number | undefined | null) => value != null && Number.isFinite(value) && value > 0 ? String(value) : "";
function providerFor(instrument: MarketInstrument | null) { if (!instrument) return "Provider"; if (instrument.market === "crypto") return "CoinDCX"; if (instrument.market === "forex") return "Exness MT5"; return "Upstox"; }
function suggestedSide(direction: string | undefined): Side { const value = String(direction ?? "").toUpperCase(); return value === "SELL" || value === "SHORT" ? "sell" : "buy"; }

export function ChartExecutionPanel({ instrument, markPrice, suggestion }: Props) {
  const [mode, setMode] = useState<Mode>("paper"), [side, setSide] = useState<Side>("buy"), [quantity, setQuantity] = useState("1"), [entry, setEntry] = useState(""), [stopLoss, setStopLoss] = useState(""), [target, setTarget] = useState(""), [autoTrailing, setAutoTrailing] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const hydrating = useRef(false), instrumentId = instrument?.id ?? "";

  useEffect(() => {
    hydrating.current = true;
    const saved = readTradingContext(mode), sameInstrument = Boolean(instrumentId && saved?.instrumentId === instrumentId);
    if (sameInstrument) {
      setQuantity(saved?.quantity || "1");
      setSide(saved?.side === "buy" || saved?.side === "sell" ? saved.side : suggestedSide(suggestion?.direction));
      setEntry(saved?.entryPrice || textNumber(suggestion?.entry));
      setStopLoss(saved?.stopLoss || textNumber(suggestion?.stopLoss));
      setTarget(saved?.targetPrice || textNumber(suggestion?.target));
    } else {
      setQuantity("1"); setSide(suggestedSide(suggestion?.direction)); setEntry(textNumber(suggestion?.entry)); setStopLoss(textNumber(suggestion?.stopLoss)); setTarget(textNumber(suggestion?.target));
    }
    setMessage(""); queueMicrotask(() => { hydrating.current = false; });
  }, [instrumentId, mode, suggestion?.direction, suggestion?.entry, suggestion?.stopLoss, suggestion?.target]);

  useEffect(() => { if (!instrumentId || !(markPrice && markPrice > 0)) return; setEntry((current) => current || String(markPrice)); }, [instrumentId, markPrice]);
  useEffect(() => { if (!instrument || hydrating.current) return; writeTradingContext(mode, { instrumentId: instrument.id, symbol: instrument.symbol, market: instrument.market, provider: providerFor(instrument), side, quantity, entryPrice: entry, stopLoss, targetPrice: target }); }, [entry, instrument, mode, quantity, side, stopLoss, target]);

  const rr = useMemo(() => { if (![entry, stopLoss, target].every(valid)) return null; const e = Number(entry), sl = Number(stopLoss), tp = Number(target), risk = Math.abs(e - sl); return risk > 0 ? Math.abs(tp - e) / risk : null; }, [entry, stopLoss, target]);
  const levelError = useMemo(() => {
    if (!valid(entry)) return "Enter a valid entry price.";
    const e = Number(entry);
    if (valid(stopLoss) && (side === "buy" ? Number(stopLoss) >= e : Number(stopLoss) <= e)) return "Optional stop loss is on the wrong side of entry.";
    if (valid(target) && (side === "buy" ? Number(target) <= e : Number(target) >= e)) return "Optional target is on the wrong side of entry.";
    return "";
  }, [entry, side, stopLoss, target]);

  async function submit(riskOverrideConfirmed = false) {
    if (!instrument) return;
    if (!valid(quantity) || !valid(entry)) { setMessage("Quantity and entry are required. Stop loss and target are optional for a manual trade."); return; }
    if (levelError) { setMessage(levelError); return; }
    const noProtection = !valid(stopLoss) || !valid(target);
    if (mode === "live" && !riskOverrideConfirmed) {
      const warning = noProtection ? "\n\n⚠ This manual trade does not have both SL and target. Zerion recommends protection, but it is not mandatory." : "";
      if (!window.confirm(`Send LIVE ${side.toUpperCase()} for ${instrument.symbol} via ${providerFor(instrument)}?\n\nQuantity ${quantity} · Entry ${entry}${valid(stopLoss) ? ` · SL ${stopLoss}` : ""}${valid(target) ? ` · Target ${target}` : ""}${warning}`)) return;
    }
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/chart/trade", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmed: true, mode, instrumentId: instrument.id, symbol: instrument.symbol, market: instrument.market, side, quantity: Number(quantity), entry: Number(entry), stopLoss: valid(stopLoss) ? Number(stopLoss) : undefined, takeProfit: valid(target) ? Number(target) : undefined, autoTrailing: valid(stopLoss) ? autoTrailing : false, riskOverrideConfirmed, strategy: suggestion?.strategy ?? "Zerion chart manual execution", rationale: suggestion?.reason ?? "User-confirmed manual chart execution" }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409 && body.error?.code === "RISK_CONFIRMATION_REQUIRED") {
        if (window.confirm(`${body.error?.message ?? "Risk confirmation required"}\n\nContinue with this quantity?`)) return void submit(true);
        setMessage("Trade not submitted."); return;
      }
      if (!response.ok) throw new Error(body.error?.message ?? "Execution failed");
      setMessage(body.data?.message ?? `${mode === "paper" ? "Paper" : "Live"} order submitted.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Execution failed"); }
    finally { setBusy(false); }
  }

  return <section className="zx-chart-execution">
    <div className="zx-chart-execution__head"><div><p className="eyebrow">PLACE AN ORDER</p><h3>{instrument?.symbol ?? "Select an instrument"}</h3><p>{instrument ? `${providerFor(instrument)} · ${instrument.market.replaceAll("-", " ")}` : "Choose a provider-backed instrument above."}</p></div><div className="zx-chart-execution__mode"><button className={mode === "paper" ? "is-active" : ""} onClick={() => setMode("paper")}>Paper</button><button className={mode === "live" ? "is-active" : ""} disabled title="Live trading is not yet verified" onClick={() => setMode("live")}>Live unavailable</button></div></div>
    <div className="zx-chart-execution__grid">
      <label>Side<select value={side} onChange={(e) => setSide(e.target.value as Side)}><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
      <label>Quantity<input type="number" min="0.000001" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
      <label>Entry<input type="number" step="any" value={entry} onChange={(e) => setEntry(e.target.value)} /></label>
      <label>Stop loss <small>(optional)</small><input type="number" step="any" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} placeholder="No SL" /></label>
      <label>Target <small>(optional)</small><input type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="No target" /></label>
      <div className="zx-chart-execution__rr"><span>Your selected R:R</span><strong>{rr == null ? "Custom / unprotected" : `1:${rr.toFixed(2)}`}</strong><small>Zerion system suggestions use an exact 1:3 target. Manual trades remain your choice.</small></div>
    </div>
    {(!valid(stopLoss) || !valid(target)) ? <div className="zx-agent-message"><TriangleAlert className="mr-2 inline h-4 w-4" />Reminder: A stop loss helps limit potential losses. Set a target to plan your exit. Neither guarantees the final fill price.</div> : null}
    <div className="zx-chart-execution__basis"><div><small>Zerion system suggestion</small><strong>{suggestion?.strategy ?? "No active system setup"}</strong></div><p>{suggestion?.reason ?? "Manual execution is independent from the Zerion 1:3 suggestion engine."}</p></div>
    <div className="zx-chart-execution__actions"><label><input type="checkbox" checked={autoTrailing} disabled={!valid(stopLoss)} onChange={(e) => setAutoTrailing(e.target.checked)} /> Auto trailing when a stop is set and the provider supports it</label><button disabled={busy || !instrument || !markPrice || mode==="live" || !valid(stopLoss)} className={mode === "live" ? "zx-exit-action" : "zx-primary-action"} onClick={() => void submit(false)}><Zap className="mr-2 h-4 w-4" />{busy ? "Submitting…" : mode === "live" ? `Confirm live via ${providerFor(instrument)}` : "Place paper trade"}</button></div>
    {message ? <div className="zx-chart-execution__message">{message}</div> : null}
    <div className="zx-chart-execution__foot"><ShieldCheck className="h-4 w-4" /><span>Zerion never auto-executes a live trade without your explicit confirmation.</span><Link href="/dashboard/positions">Positions</Link></div>
  </section>;
}
