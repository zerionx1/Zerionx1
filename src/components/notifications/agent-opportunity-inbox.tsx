"use client";
import { useEffect, useState, useRef } from "react";
import { useTradingMode } from "@/components/mobile/trading-mode";
import Link from "next/link";

import { reviewLevels } from "@/lib/risk/review-levels";
import { expiryOf } from "@/lib/notifications/opportunity-display";
type Row = {
  id: string;
  opportunity_id: string;
  event_data: Record<string, unknown>;
};
function Ticket({ row }: { row: Row }) {
  const { mode,owner } = useTradingMode(),
    d = row.event_data;
  const [message, show] = useState(""),
    [busy, setBusy] = useState(false);
  const [declined,decline]=useState(false);
  const [qty,quantityChanged]=useState(()=>mode==="paper"?String(d.quantity??""):"");
  const [sl,stopChanged]=useState(String(d.stopLoss));
  const [tp,targetChanged]=useState(String(d.target));
  const storage=["zx-decline",owner,mode,row.opportunity_id].join("-");
  useEffect(()=>{try{decline(sessionStorage.getItem(storage)==="1")}catch{}},[storage]);
  const sending = useRef(false);
  const live = mode === "live",
    label = live ? "Real" : "Paper";
  const dir = String(d.direction).toLowerCase();
  const side =
    dir === "long-watch" || dir === "long" || dir === "buy"
      ? "buy"
      : dir === "short-watch" || dir === "short" || dir === "sell"
        ? "sell"
        : null;
  const entry = Number(d.entry),
    stop = Number(d.stopLoss);
  if (!side || !(entry > 0) || !(stop > 0) || !Number(d.target)) return null;
  const symbol = String(d.symbol);
  const fx=d.market==="forex"||/^(EURUSD|XAUUSD)/i.test(symbol);
  const units=Number(qty);
  const preview=reviewLevels(side,entry,stop,Number(sl),Number(tp));
  const fmt=(v:number)=>v.toLocaleString("en-IN",{maximumFractionDigits:3});
  const currency=fx?"USD":symbol.includes("USDT")?"USDT":"INR";
  if(declined)return <div className="z-card z-row">{symbol} · Declined<button className="z-control" onClick={()=>{decline(false);try{sessionStorage.removeItem(storage)}catch{}}}>Undo</button></div>;
  if(live&&(String(d.instrumentId).includes("_INDEX|")||String(d.instrumentId).startsWith("coindcx:")))return <article className="z-card"><h2>{symbol} · Real</h2><p>{side.toUpperCase()} · Entry {entry} · SL {stop} · Target {Number(d.target)}</p><a className="z-control" href={"/dashboard/charts?mode=live&symbol="+encodeURIComponent(symbol)}>Review on chart</a></article>;
  return (
    <form
      className="z-card z-library"
      onSubmit={async (event) => {
        event.preventDefault();
        if (sending.current) return;
        const form = new FormData(event.currentTarget),
          quantity = Number(form.get("quantity"));
        const levels = reviewLevels(
          side,
          entry,
          stop,
          Number(form.get("stop")),
          Number(form.get("target")),
        );
        if (!levels || !Number.isFinite(quantity) || quantity <= 0) {
          show(
            "Check quantity and place the stop and target on opposite sides of entry.",
          );
          return;
        }
        if ((expiryOf(d) ?? 0) <= Date.now()) {
          show("This idea has expired.");
          return;
        }
        const reviewedAt=Date.now(),clientOrderId=crypto.randomUUID();
        if (
          !window.confirm(
            label +
              " · " +
              side.toUpperCase() +
              " " +
              symbol +
              " × " +
              quantity +
              "\nEntry " +
              entry +
              " · SL " +
              levels.stopLoss +
              " · Target " +
              levels.takeProfit +
              "\n" +
              (live ? "Real funds at risk." : "Virtual funds.") +
              " Approve?",
          )
        )
          return;
        sending.current = true;
        setBusy(true);
        show("");
        try {
          const send = (riskOverrideConfirmed:boolean)=>fetch(
            "/api/agents/opportunities/" +
              encodeURIComponent(row.opportunity_id) +
              "/approve",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                confirmed: true,reviewedAt,clientOrderId,
                mode,
                quantity,
                entry,
                side,
                symbol,
                ...levels,
                riskOverrideConfirmed,
              }),
            },
          );
          let r=await send(false),body=await r.json();
          if(r.status===409&&body.error?.code==="RISK_CONFIRMATION_REQUIRED"&&window.confirm(body.error.message)){
            r=await send(true);body=await r.json();
          }
          if (!r.ok) {
            show(
              body.error?.message ??
                "Couldn’t confirm. Check orders before retrying.",
            );
            return;
          }
          await fetch("/api/notifications/inbox", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: row.id }),
          }).catch(() => {});
          if(body.data?.execution?.protectionWarning)window.alert(body.data.execution.protectionWarning);
          location.replace("/dashboard/positions?mode=" + mode);
        } catch {
          show("Check your orders before retrying.");
        } finally {
          sending.current = false;
          setBusy(false);
        }
      }}
    >
      <div className="z-row">
        <h2>{symbol}</h2>
        <strong>
          {label} · {side.toUpperCase()}
        </strong>
      </div>
      <p>
        Entry {entry} ·{" "}
        {d.probabilityState === "calibrated" &&
        Number(d.probabilitySample) >= 40 &&
        d.probability != null
          ? "Historical estimate " + Number(d.probability) + "%"
          : "Collecting results"}{" "}
        ({Number(d.probabilitySample) || 0} samples)
      </p>
      <div className="z-split">
        <label>
          Stop loss
          <input
            type="number"
            step="any"
            name="stop"
            required
            value={sl} onChange={e=>stopChanged(e.target.value)}
          />
        </label>
        <label>
          Target
          <input
            type="number"
            step="any"
            name="target"
            required
            value={tp} onChange={e=>targetChanged(e.target.value)}
          />
        </label>
      </div>
      {d.market==="india"&&<Link className="z-control" href="/dashboard/markets/fno">Index levels · review option prices and lots ↗</Link>}
      <label>
        {fx&&live?"Volume in lots":"Quantity in units"}
        <input
          type="number"
          name="quantity"
          min="0.000001"
          step="any"
          value={qty} placeholder="Enter quantity" onChange={e=>quantityChanged(e.target.value)}
          required
        />
      </label>
      {preview?<section className="zx-risk-preview p-4">
        <strong>Risk / reward · 1 : {fmt(preview.riskReward)}</strong>
        <div className="z-split">
          <span>Stop distance<b>{fmt(Math.abs(entry-Number(sl))/entry*100)}%</b></span>
          <span>Target distance<b>{fmt(Math.abs(entry-Number(tp))/entry*100)}%</b></span>
        </div>
        {fx&&live?<p>Price distances only. Cash exposure depends on MT5 contract size and account currency.</p>:units>0&&Number.isFinite(units)?<p>Estimated loss {fmt(units*Math.abs(entry-Number(sl)))} {currency} · potential gain {fmt(units*Math.abs(entry-Number(tp)))} {currency} before fees and slippage.</p>:<p>Enter units for estimated exposure.</p>}
      </section>:<p role="alert">Check the stop and target direction.</p>}
      <button type="button" disabled={busy} className="z-control" onClick={()=>{decline(true);try{sessionStorage.setItem(storage,"1")}catch{}}}>Decline</button>
      <small>
        Adjust levels to match your risk settings.
        Prices can change and losses are possible.
      </small>
      <button
        disabled={!preview || !(units>0) || busy}
        className="z-solid"
      >
        {busy
          ? "Submitting…"
          : "Approve " + label + " order"}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
export function AgentOpportunityInbox() {
  const {mode,owner}=useTradingMode();
  const [rows, set] = useState<Row[]>([]),
    [message, status] = useState("Loading ideas…");
  useEffect(() => {
    const c = new AbortController();
    let timer: number;
    async function load() {
      try {
        const r = await fetch("/api/notifications/inbox", {
          cache: "no-store",
          signal: c.signal,
        });
        if (!r.ok) throw Error();
        const b = await r.json();
        const active = (b.data.notifications as Row[]).filter(
          (row) =>
            row.opportunity_id &&
            row.event_data &&
            (expiryOf(row.event_data) ?? 0) > Date.now(),
        );
        if (!c.signal.aborted) {
          set(active);
          status(active.length ? "" : "No active trade ideas.");
        }
      } catch {
        if (!c.signal.aborted) {
          set([]);
          status("Trade ideas unavailable. Retrying…");
        }
      }
      if (!c.signal.aborted) timer = window.setTimeout(load, 20000);
    }
    void load();
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, []);
  return (
    <section className="z-library">
      <h2>Trade ideas</h2>
      {message && <p>{message}</p>}
      {rows.map((row) => (
        <Ticket
          key={[mode,owner,
            row.opportunity_id,
            row.event_data.entry,
            row.event_data.stopLoss,
            row.event_data.direction,
          ].join("-")}
          row={row}
        />
      ))}
    </section>
  );
}
