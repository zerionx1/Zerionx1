"use client";
import {useZerionMarketStream} from "@/hooks/use-zerion-market-stream";
import {displayPnl,usableTick} from "@/lib/market-data/display-tick";
import {useTradingMode} from "@/components/mobile/trading-mode";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LogOut, RefreshCw } from "lucide-react";
import Link from "next/link";
import { isRealMt5Account, reportedNumber } from "@/lib/dashboard/position-display";

type ViewMode = "paper" | "live";
type ExitKind = "paper" | "upstox" | "mt5" | "coindcx" | "none";
type PositionRow = {
  streamId?:string;rate?:number;estimated?:boolean;
  id: string;
  mode: "paper" | "live";
  broker: string;
  market: string;
  symbol: string;
  side: string;
  quantity: number;
  entry: number;
  mark: number;
  pnl: number | null;
  stopLoss?: number;
  target?: number;
  trailing?: string;
  exitKind: ExitKind;
  exitRef?: string;
  product?: string;
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const s = (v: unknown) => String(v ?? "");


function pnlOrCalculated(raw: unknown, mark: number, entry: number, signedQty: number) {
  return reportedNumber(raw) ?? (mark > 0 && entry > 0 ? (mark - entry) * signedQty : null);
}

function unwrap(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    if (Array.isArray(row.positions)) return row.positions as Record<string, unknown>[];
    if (Array.isArray(row.data)) return row.data as Record<string, unknown>[];
    if (row.data && typeof row.data === "object") return unwrap(row.data);
  }
  return [];
}

const displayPrice=(v:number|undefined|null)=>v?v.toLocaleString("en-IN",{maximumFractionDigits:Math.abs(v)<1?8:Math.abs(v)<100?5:2}):"—";
function paperRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows
    .filter((r) => n(r.quantity) !== 0)
    .map((r, i) => ({
      id: s(r.id) || `paper-${i}`,
      mode: "paper",
      broker: "Paper",streamId:s(r.instrumentId??r.instrument_id),rate:n(r.paperRate??r.paper_rate)||1,
      market: s(r.market) || "Paper",
      symbol: s(r.symbol),
      side: n(r.quantity) >= 0 ? "LONG" : "SHORT",
      quantity: n(r.quantity),
      entry: n(r.averagePrice ?? r.average_price) / (n(r.paperRate)||1),
      mark: n(r.markPrice ?? r.mark_price) / (n(r.paperRate)||1),
      pnl: pnlOrCalculated(
        r.unrealizedPnl ?? r.unrealized_pnl,
        n(r.markPrice ?? r.mark_price),
        n(r.averagePrice ?? r.average_price),
        n(r.quantity),
      ),
      stopLoss: n(r.stopLoss ?? r.stop_loss) / (n(r.paperRate)||1) || undefined,
      target: n(r.targetPrice ?? r.target_price) / (n(r.paperRate)||1) || undefined,
      trailing: "Paper risk controls",
      exitKind: "paper",
      exitRef: s(r.id),
    }));
}

function upstoxRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows
    .filter((r) => n(r.quantity ?? r.net_quantity) !== 0)
    .map((r, i) => {
      const q = n(r.quantity ?? r.net_quantity);
      const instrument = s(r.instrument_token ?? r.instrument_key);
      const entry = n(r.average_price ?? r.averagePrice ?? r.buy_price);
      const mark = n(r.last_price ?? r.ltp ?? r.mark_price);
      return {
        id: instrument || `up-${i}`,
        mode: "live",
        broker: "Upstox",streamId:instrument?"upstox:"+instrument:undefined,
        market: "India",
        symbol: s(r.trading_symbol ?? r.tradingsymbol ?? r.symbol),
        side: q >= 0 ? "LONG" : "SHORT",
        quantity: q,
        entry,
        mark,
        pnl: pnlOrCalculated(r.pnl ?? r.unrealised, mark, entry, q),
        stopLoss: n(r.stop_loss ?? r.stopLoss) || undefined,
        target: n(r.target ?? r.target_price) || undefined,
        trailing: "Broker managed",
        exitKind: instrument ? "upstox" : "none",
        exitRef: instrument || undefined,
        product: s(r.product) || "I",
      } satisfies PositionRow;
    });
}

function mt5Rows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows.map((r, i) => {
    const q = n(r.volume);
    const signed = n(r.type) === 0 ? q : -q;
    const ticket = s(r.ticket);
    const entry = n(r.price_open);
    const mark = n(r.price_current);
    return {
      id: ticket || `mt5-${i}`,
      mode: "live",
      broker: "Exness MT5",streamId:r.symbol?"forex:"+r.symbol:undefined,
      market: "Forex",
      symbol: s(r.symbol),
      side: signed >= 0 ? "LONG" : "SHORT",
      quantity: q,
      entry,
      mark,
      pnl: reportedNumber(r.profit),
      stopLoss: n(r.sl) || undefined,
      target: n(r.tp) || undefined,
      trailing: "Dynamic / MT5",
      exitKind: ticket ? "mt5" : "none",
      exitRef: ticket || undefined,
    };
  });
}

function coinFutureRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows
    .filter((r) => Math.abs(n(r.active_pos ?? r.quantity ?? r.position_size)) > 0)
    .map((r, i) => {
      const signed = n(r.active_pos ?? r.quantity ?? r.position_size);
      const q = Math.abs(signed);
      const id = s(r.id ?? r.position_id);
      const entry = n(r.avg_price ?? r.average_price ?? r.entry_price);
      const mark = n(r.mark_price ?? r.current_price ?? r.ltp);
      return {
        id: id || `cdx-f-${i}`,
        mode: "live",
        broker: "CoinDCX",
        market: "Crypto Futures",streamId:r.pair?"coindcx-futures:"+r.pair:undefined,
        symbol: s(r.pair ?? r.symbol ?? r.market),
        side: signed >= 0 ? "LONG" : "SHORT",
        quantity: q,
        entry,
        mark,
        pnl: reportedNumber(r.unrealized_pnl ?? r.unrealised_pnl ?? r.pnl),
        stopLoss: n(r.stop_loss_trigger ?? r.stop_loss_price ?? r.stop_loss) || undefined,
        target: n(r.take_profit_trigger ?? r.take_profit_price ?? r.take_profit) || undefined,
        trailing: "CoinDCX TPSL",
        exitKind: id ? "coindcx" : "none",
        exitRef: id || undefined,
      };
    });
}

function coinHoldingRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows
    .filter((r) => n(r.balance ?? r.available_balance ?? r.total_balance) > 0)
    .slice(0, 100)
    .map((r, i) => ({
      id: `holding-${s(r.currency ?? r.symbol) || i}`,
      mode: "live",
      broker: "CoinDCX",
      market: "Crypto Wallet",
      symbol: s(r.currency ?? r.symbol),
      side: "HOLD",
      quantity: n(r.balance ?? r.available_balance ?? r.total_balance),
      entry: 0,
      mark: 0,
      pnl: null,
      trailing: "—",
      exitKind: "none",
    }));
}

function forexPaperRows(rows: Record<string, unknown>[], internal = false): PositionRow[] {
  return rows.filter(row => n(internal ? row.units : row.volume) > 0).map(row => ({
    id: s(row.id), mode: "paper", broker: internal ? "Zerion Forex (INR)" : "Legacy Forex sandbox (USD)", market: "Forex",
    symbol: s(row.symbol), side: s(row.side).toUpperCase(), quantity: n(internal ? row.units : row.volume),
    entry: n(row.openPrice), mark: n(row.currentPrice), pnl: reportedNumber(row.profit),
    stopLoss: reportedNumber(row.stopLoss) ?? undefined, target: reportedNumber(row.takeProfit) ?? undefined,
    exitKind: "none",
  }));
}

export function UnifiedPositionsCenter({summaryOnly=false}:{summaryOnly?:boolean}={}) {
  const {mode}=useTradingMode();
  const [paper, setPaper] = useState<PositionRow[]>([]);
  const [forexPaper, setForexPaper] = useState<PositionRow[]>([]);
  const [internalForex, setInternalForex] = useState<PositionRow[]>([]);
  const [sourceState, setSourceState] = useState<Record<string, string>>({});
  const [upstox, setUpstox] = useState<PositionRow[]>([]);
  const [coindcx, setCoindcx] = useState<PositionRow[]>([]);
  const [mt5, setMt5] = useState<PositionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [exitBusy, setExitBusy] = useState("");
  const [message, setMessage] = useState("");
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);
  const inFlight = useRef(new Set<ViewMode>());

  const rows = useMemo(() => [...paper, ...internalForex, ...forexPaper, ...upstox, ...coindcx, ...mt5], [paper, internalForex, forexPaper, upstox, coindcx, mt5]);

  const load = useCallback(async (manual = false) => {
    if (inFlight.current.has(mode)) return;
    inFlight.current.add(mode);
    if (manual) setBusy(true);

    const get = async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? `${url} unavailable`);
      return body;
    };

    try {
      const status = (name: string, state: string) => setSourceState(previous => ({ ...previous, [name]: state }));
      const jobs = mode === "paper" ? [
        get("/api/paper/positions")
          .then(body => { setPaper(paperRows(unwrap(body.data))); status("Paper", "Updated"); })
          .catch(() => status("Paper", "Unavailable · last successful data only")),
        get("/api/paper/forex/internal/positions")
          .then(body => {
            setInternalForex(forexPaperRows(unwrap(body.data?.positions), true));
            status("Zerion Forex (INR)", body.data?.state === "ready" ? "Updated" : "Account " + String(body.data?.state ?? "unavailable"));
          })
          .catch(() => status("Zerion Forex (INR)", "Unavailable · last successful data only")),
        get("/api/paper/forex/positions")
          .then(body => {
            setForexPaper(forexPaperRows(unwrap(body.data?.positions)));
            status("Legacy Forex sandbox (USD)", body.data?.state === "ready" ? "Updated" : "Account " + String(body.data?.state ?? "unavailable"));
          })
          .catch(() => status("Legacy Forex sandbox (USD)", "Unavailable · last successful data only")),
      ] : [
        get("/api/live/account?broker=upstox")
          .then(body => { setUpstox(upstoxRows(unwrap(body.data?.positions))); status("Upstox", "Updated"); })
          .catch(() => status("Upstox", "Unavailable · last successful data only")),
        get("/api/live/account?broker=coindcx")
          .then(body => {
            setCoindcx([...coinFutureRows(unwrap(body.data?.futuresPositions)), ...coinHoldingRows(unwrap(body.data?.balances))]);
            status("CoinDCX", "Updated");
          })
          .catch(() => status("CoinDCX", "Unavailable · last successful data only")),
        get("/api/live/account?broker=exness-mt5")
          .then(body => {
            const real = isRealMt5Account(body.data?.environment);
            setMt5(real ? mt5Rows(unwrap(body.data?.positions)) : []);
            status("Exness MT5", real ? "Updated" : "Demo or unverified environment · excluded from live");
          })
          .catch(() => { setMt5([]); status("Exness MT5", "Unavailable · account environment unverified"); }),
      ];
      await Promise.allSettled(jobs);
      setSyncedAt(new Date());
    } finally {
      inFlight.current.delete(mode);
      if (manual) setBusy(false);
    }
  }, [mode]);

  // Position/mark state refreshes while visible.
  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(false);
    }, mode === "paper" ? 4000 : 5000);
    const onVisible = () => {
      if (!document.hidden) void load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, mode]);

  // Broker lifecycle reconciliation is intentionally separate from the 1-second
  // P&L refresh so a slow MT5/other provider cannot hide Paper positions.
  useEffect(() => {
    if (mode !== "live") return;
    const reconcile = () => {
      if (document.hidden) return;
      void fetch("/api/live/reconcile", { method: "POST", cache: "no-store" }).catch(() => {});
    };
    reconcile();
    const timer = window.setInterval(reconcile, 15000);
    return () => window.clearInterval(timer);
  }, [mode]);

  const active=useMemo(()=>rows.filter(row=>row.mode===mode),[rows,mode]);
  const ticks=useZerionMarketStream(active.map(row=>row.streamId??""));
  const visible=active.map(row=>{
    if(!row.streamId||sourceState[row.broker]!=="Updated")return row;
    const tick=ticks[row.streamId.toUpperCase()];
    if(!usableTick(tick,row.streamId))return row;
    if(row.exitKind==="mt5"){
      const profit=tick.ticketProfit?.[row.id];
      return {...row,mark:(row.side==="LONG"?tick.bid:tick.ask)||tick.price,pnl:typeof profit==="number"&&Number.isFinite(profit)?profit:row.pnl};
    }
    const signed=row.side==="SHORT"?-Math.abs(row.quantity):Math.abs(row.quantity);
    const pnl=displayPnl(tick.price,row.entry,signed,row.rate);
    return pnl===null?row:{...row,mark:tick.price,pnl,estimated:true};
  });
  const sources = mode === "paper" ? ["Paper", ...(internalForex.length?["Zerion Forex (INR)"]:[]), ...(forexPaper.length?["Legacy Forex sandbox (USD)"]:[])] : ["Upstox", "CoinDCX", "Exness MT5"];

  async function exitPosition(row: PositionRow) {
    if (row.mode !== mode || row.exitKind === "none" || exitBusy || sourceState[row.broker] !== "Updated") return;
    if (
      !window.confirm(
        row.mode === "paper"
          ? `Exit paper ${row.symbol} now?`
          : `Exit REAL ${row.broker} ${row.symbol} now?`,
      )
    )
      return;

    const key = `${row.mode}-${row.broker}-${row.id}`;
    setExitBusy(key);
    setMessage("");
    try {
      let response: Response;
      if (row.exitKind === "paper") {
        response = await fetch("/api/paper/positions/close", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ positionId: row.exitRef || row.id }),
        });
      } else if (row.exitKind === "upstox") {
        response = await fetch("/api/live/positions/exit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            broker: "upstox",
            instrumentToken: row.exitRef,
            quantity: row.quantity,
            product: row.product || "I",
          }),
        });
      } else if (row.exitKind === "coindcx") {
        response = await fetch("/api/live/positions/exit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ broker: "coindcx", positionId: row.exitRef }),
        });
      } else {
        response = await fetch("/api/live/positions/exit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            broker: "exness-mt5",
            ticket: Number(row.exitRef),
            volume: Math.abs(row.quantity),
          }),
        });
      }
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? "Position exit failed");
      setMessage(`${row.symbol} exit request completed. Syncing…`);
      await load(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Position exit failed");
    } finally {
      setExitBusy("");
    }
  }

  return (
    <div className="space-y-5 zx-positions-center">
      <section className="zx-position-summary x1-luxury-panel">
        <div className="x1-panel-heading">
          <div>
            <span className="x1-kicker">{mode === "paper" ? "PAPER · SIMULATED" : "LIVE · BROKER ACCOUNTS"}</span>
            <h3>{summaryOnly?"Open P&L by broker":mode === "paper" ? "Paper positions" : "Live positions"}</h3>
            <small className="zx-position-auto">
              {syncedAt ? "Last refresh attempt " + syncedAt.toLocaleTimeString() : "Awaiting account data"}
            </small>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sources.map(source=>{
            const group=visible.filter(row=>row.broker===source&&row.market!=="Crypto Wallet");
            const ready=sourceState[source]==="Updated";
            const sum=group.reduce((total,row)=>total+(row.pnl??NaN),0);
            const unit=source==="Upstox"||source==="Paper"||source.includes("(INR)")?"₹":source==="Exness MT5"?"":"USDT ";
            return <article key={source} className="x1-metric-card">
              <span>{source}</span>
              <strong data-tone={ready&&Number.isFinite(sum)?sum>=0?"profit":"loss":undefined}>
                {ready&&group.length&&Number.isFinite(sum)?unit+sum.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}):"—"}
              </strong>
              <small>{ready?group.length+" open · "+(group.length?"Unrealized":"No positions"):sourceState[source]??"Loading…"}</small>
            </article>
          })}
        </div>
      </section>

      <section className="x1-luxury-panel">
        <div className="zx-position-toolbar">
          <button
            className="zx-secondary-action"
            onClick={() => void load(true)}
            disabled={busy}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            {busy ? "Syncing…" : "Sync now"}
          </button>
        </div>

        {message ? <div className="zx-agent-message">{message}</div> : null}

        {!summaryOnly&&sources.map(source => <section key={source} className="space-y-3 p-3" aria-label={source + " positions"}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h3>{source}</h3><small role="status">{sourceState[source] ?? "Not loaded"}</small></div>
          <div className="zx-position-grid">
          {visible.filter(row => row.broker === source).map((row) => {
            const key = `${row.mode}-${row.broker}-${row.id}`;
            const canExit = row.exitKind !== "none" && sourceState[source] === "Updated";
            return (
              <article className="zx-position-card" key={key}>
                <div className="zx-position-card__top">
                  <div>
                    <strong>{row.symbol || "Unknown"}</strong>
                    <div className="zx-position-meta">
                      <span className="data-badge">{row.mode === "paper" ? "PAPER" : "REAL"}</span>

                      <span>{row.market}</span>
                      <span>{row.side}</span>
                    </div>
                  </div>
                  <strong data-tone={row.pnl === null ? undefined : row.pnl >= 0 ? "profit" : "loss"}>
                    {row.pnl === null ? "P&L unavailable" : (row.pnl >= 0 ? "+" : "") + (row.mode==="paper"?"₹":"")+row.pnl.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}
                  </strong>
                </div>

                <div className="zx-position-metrics">
                  <div><small>Quantity</small><strong>{Math.abs(row.quantity)}</strong></div>
                  <div><small>Entry</small><strong>{displayPrice(row.entry)}</strong></div>
                  <div><small>{row.estimated?"Latest · est. P&L":"Last sync"}</small><strong>{displayPrice(row.mark)}</strong></div>
                  <div><small>SL / Target</small><strong>{displayPrice(row.stopLoss)} / {displayPrice(row.target)}</strong></div>
                </div>

                <div className="zx-position-actions">
                  {canExit ? (
                    <button
                      type="button"
                      className="zx-position-exit"
                      disabled={exitBusy === key}
                      onClick={() => void exitPosition(row)}
                    >
                      <LogOut className="h-4 w-4" />
                      {exitBusy === key
                        ? "Exiting…"
                        : row.mode === "paper"
                          ? "Exit paper position"
                          : "Exit real position"}
                    </button>
                  ) : (
                    <small>
                      {row.broker === "Zerion Forex (INR)" ? <Link href="/dashboard/markets/forex/paper">Manage internal Forex position</Link> : row.broker === "Legacy Forex sandbox (USD)" ? <Link href="/dashboard/markets/forex#forex-paper">Manage in Forex paper workspace</Link> : row.market === "Crypto Wallet"
                        ? "Wallet holding; use CoinDCX spot trading to sell it."
                        : "A verified position and fresh account response are required to exit."}
                    </small>
                  )}
                </div>
              </article>
            );
          })}
        </div>

          {!visible.some(row => row.broker === source) && <p className="zx-position-empty">{sourceState[source] === "Updated" ? "No positions in this account." : "Position data not confirmed."}</p>}
        </section>)}
      </section>
    </div>
  );
}
