"use client";

import { SwitchMode } from "@/components/mobile/trading-mode";
import { executionPolicy } from "@/config/execution";
import { useEffect, useMemo, useState } from "react";

import type { MarketInstrument } from "@/types/market";

type Suggestion = {
  direction?: string;
  entry?: number;
  stopLoss?: number;
  target?: number;
  confidence?: number;
  strategy?: string;
  reason?: string;
};
type Props = {
  instrument: MarketInstrument | null;
  markPrice: number | null;
  onSubmitted?: () => void;
  suggestion?: Suggestion;
};
import { useTradingMode } from "@/components/mobile/trading-mode";
type Side = "buy" | "sell";

const valid = (value: string) =>
  Number.isFinite(Number(value)) && Number(value) > 0;
const textNumber = (value: number | undefined | null) =>
  value != null && Number.isFinite(value) && value > 0 ? String(value) : "";
function providerFor(instrument: MarketInstrument | null) {
  if (!instrument) return "Provider";
  if (instrument.market === "crypto") return "CoinDCX";
  if (instrument.market === "forex") return "Exness MT5";
  return "Upstox";
}
export function ChartExecutionPanel({
  instrument,
  markPrice,
  suggestion,
  onSubmitted,
}: Props) {
  const { mode } = useTradingMode();
  const [side, setSide] = useState<Side>("buy"),
    [quantity, setQuantity] = useState("1"),
    [stopLoss, setStopLoss] = useState(""),
    [target, setTarget] = useState(""),
    [uncertain, setUncertain] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const instrumentId = instrument?.id ?? "";
  const entry = textNumber(markPrice);
  const levelError = useMemo(() => {
    if (!valid(quantity)) return "Enter a positive quantity.";
    if (!entry) return "Waiting for a fresh price.";
    if (
      stopLoss &&
      (!valid(stopLoss) ||
        (side === "buy" ? +stopLoss >= +entry : +stopLoss <= +entry))
    )
      return (
        "For a " +
        side +
        ", set the stop " +
        (side === "buy" ? "below " : "above ") +
        entry +
        " or clear it."
      );
    if (
      target &&
      (!valid(target) ||
        (side === "buy" ? +target <= +entry : +target >= +entry))
    )
      return (
        "Set the target " +
        (side === "buy" ? "above " : "below ") +
        entry +
        " or clear it."
      );
    if(mode==="live"&&instrument?.market==="indian-index")return "Choose a tradable contract in the option chain.";
    if(mode==="live"&&(!stopLoss||!target))return "Enter your stop and target to check real order risk.";
    return "";
  }, [quantity, entry, side, stopLoss, target,mode,instrument?.market]);
  useEffect(() => {
    setMessage("");
  }, [quantity, side, stopLoss, target, mode, instrumentId]);
  async function submit(riskOverrideConfirmed = false): Promise<void> {
    if (!instrument) return;
    if (!valid(quantity) || !valid(entry)) {
      setMessage("Quantity and entry are required.");
      return;
    }
    if (levelError) {
      setMessage(levelError);
      return;
    }
    const reviewedAt=Date.now();
    if (mode === "live") {
      if (
        !window.confirm(
          `Send LIVE ${side.toUpperCase()} for ${instrument.symbol} via ${providerFor(instrument)} (${providerFor(instrument)==="Upstox"?"intraday":instrument.market==="forex"?"lots":"units"})?\n\nQuantity ${quantity} · Entry ${entry}${valid(stopLoss) ? ` · SL ${stopLoss}` : ""}${valid(target) ? ` · Target ${target}` : ""}`,
        )
      )
        return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/chart/trade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          confirmed: true, ...(mode==="live"?{reviewedAt,clientOrderId:crypto.randomUUID()}:{}),
          mode,
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          market: instrument.market,
          side,
          quantity: Number(quantity),
          entry: Number(entry),
          stopLoss: valid(stopLoss) ? Number(stopLoss) : undefined,
          takeProfit: valid(target) ? Number(target) : undefined,
          autoTrailing: false,
          riskOverrideConfirmed,
          strategy: suggestion?.strategy ?? "Zerion chart manual execution",
          rationale:
            suggestion?.reason ?? "User-confirmed manual chart execution",
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (
        mode==="paper" && !riskOverrideConfirmed && response.status === 409 &&
        body.error?.code === "RISK_CONFIRMATION_REQUIRED"
      ) {
        if (
          window.confirm(
            `${body.error?.message ?? "Risk confirmation required"}\n\nContinue with this quantity?`,
          )
        )
          return await submit(true);
        setMessage("Trade not submitted.");
        return;
      }
      if(mode==="live"&&response.ok&&!body.data?.proposalId){setUncertain(true);throw new Error("Broker status unconfirmed.");}
      if(mode==="live"&&(response.status>=500||body.error?.code==="REVIEW_REQUIRED"))setUncertain(true);
      if (!response.ok)
        throw new Error(body.error?.message ?? "Execution failed");
      onSubmitted?.();
      setMessage(
        body.data?.message ??
          `${mode === "paper" ? "Paper" : "Live"} order submitted.`,
      );
    } catch (error) {
      if(mode==="live"&&error instanceof TypeError)setUncertain(true);
      setMessage(error instanceof Error ? error.message : "Execution failed");
    } finally {
      setBusy(false);
    }
  }

  const blocked = mode === "live" && !executionPolicy.allowManualLive;
  return (
    <section className="zt-ticket">
      <header>
        <strong>{instrument?.symbol}</strong>
        <SwitchMode />
      </header>
      <div className="zt-fields">
        <div className="zt-side">
          {(["buy", "sell"] as const).map((x) => (
            <button
              key={x}
              disabled={busy}
              aria-pressed={side === x}
              onClick={() => setSide(x)}
            >
              {x === "buy" ? "Buy" : "Sell"}
            </button>
          ))}
        </div>
        <label>
          {mode==="live"&&instrument?.market==="forex"?"Lots":"Quantity"}
          <input
            disabled={busy}
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </label>
        <label>
          Market price<output>{entry || "—"}</output>
        </label>
        <label>
          Stop loss
          <input
            disabled={busy}
            inputMode="decimal"
            placeholder={mode==="live"?"Required":"Optional"}
            value={stopLoss}
            onChange={(e) => setStopLoss(e.target.value)}
          />
        </label>
        <label>
          Target
          <input
            disabled={busy}
            inputMode="decimal"
            placeholder={mode==="live"?"Required":"Optional"}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
      </div>
      {valid(entry)&&valid(stopLoss)&&valid(target)&&!levelError&&<small>Risk / reward · 1 : {(Math.abs(+target-+entry)/Math.abs(+entry- +stopLoss)).toFixed(2)}</small>}
      {mode==="live"&&instrument?.market==="crypto"&&<small>Futures only. Requires a verified fixed IP. Check protection after submission.</small>}
      {uncertain&&<p role="alert">Check orders at your broker before reopening this ticket.</p>}
      {blocked ? (
        <p role="status">
          Real orders are disabled. Switch to Paper to practise.
        </p>
      ) : message || levelError ? (
        <p role="alert">{message || levelError}</p>
      ) : !stopLoss ? (
        <small>A stop loss can help limit losses.</small>
      ) : null}
      <button
        className="zt-submit"
        disabled={uncertain || busy || blocked || !instrument || !!levelError}
        onClick={() => void submit()}
      >
        {busy
          ? "Submitting…"
          : (mode === "paper" ? "Place paper " : "Review real ") + side}
      </button>
      <nav className="zt-tabs" aria-label="Trading shortcuts">
        <a href={"/dashboard/positions?mode="+mode}>Positions</a>
        <a href={"/dashboard/"+(mode==="paper"?"paper":"live-trading")+"/pnl"}>P&amp;L</a>
        <a href={"/dashboard/risk?mode="+mode}>Risk limits</a>
      </nav>
    </section>
  );
}
