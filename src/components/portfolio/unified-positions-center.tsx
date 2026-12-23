"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LogOut, RefreshCw } from "lucide-react";

type ViewMode = "all" | "paper" | "live";
type ExitKind = "paper" | "upstox" | "mt5" | "coindcx" | "none";
type PositionRow = {
  id: string;
  mode: "paper" | "live";
  broker: string;
  market: string;
  symbol: string;
  side: string;
  quantity: number;
  entry: number;
  mark: number;
  pnl: number;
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
const finite = (v: unknown) => Number.isFinite(Number(v));

function pnlOrCalculated(raw: unknown, mark: number, entry: number, signedQty: number) {
  return finite(raw) ? Number(raw) : mark > 0 && entry > 0 ? (mark - entry) * signedQty : 0;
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

function paperRows(rows: Record<string, unknown>[]): PositionRow[] {
  return rows
    .filter((r) => n(r.quantity) !== 0)
    .map((r, i) => ({
      id: s(r.id) || `paper-${i}`,
      mode: "paper",
      broker: "Paper",
      market: s(r.market) || "Paper",
      symbol: s(r.symbol),
      side: n(r.quantity) >= 0 ? "LONG" : "SHORT",
      quantity: n(r.quantity),
      entry: n(r.averagePrice ?? r.average_price),
      mark: n(r.markPrice ?? r.mark_price),
      pnl: pnlOrCalculated(
        r.unrealizedPnl ?? r.unrealized_pnl,
        n(r.markPrice ?? r.mark_price),
        n(r.averagePrice ?? r.average_price),
        n(r.quantity),
      ),
      stopLoss: n(r.stopLoss ?? r.stop_loss) || undefined,
      target: n(r.targetPrice ?? r.target_price) || undefined,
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
        broker: "Upstox",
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
      broker: "Exness MT5",
      market: "Forex",
      symbol: s(r.symbol),
      side: signed >= 0 ? "LONG" : "SHORT",
      quantity: q,
      entry,
      mark,
      pnl: pnlOrCalculated(r.profit, mark, entry, signed),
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
        market: "Crypto Futures",
        symbol: s(r.pair ?? r.symbol ?? r.market),
        side: signed >= 0 ? "LONG" : "SHORT",
        quantity: q,
        entry,
        mark,
        pnl: pnlOrCalculated(r.unrealized_pnl ?? r.unrealised_pnl ?? r.pnl, mark, entry, signed),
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
      pnl: 0,
      trailing: "—",
      exitKind: "none",
    }));
}

export function UnifiedPositionsCenter() {
  const [mode, setMode] = useState<ViewMode>("paper");
  const [paper, setPaper] = useState<PositionRow[]>([]);
  const [upstox, setUpstox] = useState<PositionRow[]>([]);
  const [coindcx, setCoindcx] = useState<PositionRow[]>([]);
  const [mt5, setMt5] = useState<PositionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [exitBusy, setExitBusy] = useState("");
  const [message, setMessage] = useState("");
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);
  const inFlight = useRef(false);

  const rows = useMemo(() => [...paper, ...upstox, ...coindcx, ...mt5], [paper, upstox, coindcx, mt5]);

  const load = useCallback(async (manual = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setBusy(true);

    const get = async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? `${url} unavailable`);
      return body;
    };

    try {
      const jobs = [
        get("/api/paper/positions")
          .then((body) => setPaper(paperRows(unwrap(body.data))))
          .catch(() => {}),
        get("/api/live/account?broker=upstox")
          .then((body) => setUpstox(upstoxRows(unwrap(body.data?.positions))))
          .catch(() => {}),
        get("/api/live/account?broker=coindcx")
          .then((body) => {
            const futures = coinFutureRows(unwrap(body.data?.futuresPositions));
            const holdings = coinHoldingRows(unwrap(body.data?.balances));
            setCoindcx([...futures, ...holdings]);
          })
          .catch(() => {}),
        get("/api/live/account?broker=exness-mt5")
          .then((body) => setMt5(mt5Rows(unwrap(body.data?.positions))))
          .catch(() => {}),
      ];
      await Promise.allSettled(jobs);
      setSyncedAt(new Date());
    } finally {
      inFlight.current = false;
      if (manual) setBusy(false);
    }
  }, []);

  // Position/mark state refreshes every second while visible.
  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(false);
    }, 1000);
    const onVisible = () => {
      if (!document.hidden) void load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // Broker lifecycle reconciliation is intentionally separate from the 1-second
  // P&L refresh so a slow MT5/other provider cannot hide Paper positions.
  useEffect(() => {
    const reconcile = () => {
      if (document.hidden) return;
      void fetch("/api/live/reconcile", { method: "POST", cache: "no-store" }).catch(() => {});
    };
    reconcile();
    const timer = window.setInterval(reconcile, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const visible = useMemo(
    () => rows.filter((r) => mode === "all" || r.mode === mode),
    [rows, mode],
  );
  const paperPnl = paper.reduce((a, b) => a + b.pnl, 0);
  const liveRows = rows.filter((r) => r.mode === "live" && r.market !== "Crypto Wallet");


  async function exitPosition(row: PositionRow) {
    if (row.exitKind === "none" || exitBusy) return;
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
            <span className="x1-kicker">UNIFIED EXPOSURE</span>
            <h3>{rows.filter((r) => r.market !== "Crypto Wallet").length} open positions</h3>
            <small className="zx-position-auto">
              Live refresh every 1 second
              {syncedAt ? ` · last sync ${syncedAt.toLocaleTimeString()}` : ""}
            </small>
          </div>
        </div>
        <div className="x1-summary-list">
          <div>
            <span>Paper P&amp;L</span>
            <strong>{paperPnl >= 0 ? "+" : ""}{paperPnl.toFixed(2)}</strong>
          </div>
          <div>
            <span>Live P&amp;L</span>
            <strong>See broker account</strong>
          </div>
          <div>
            <span>Live brokers</span>
            <strong>{new Set(liveRows.map((r) => r.broker)).size}</strong>
          </div>
        </div>
      </section>

      <section className="x1-luxury-panel">
        <div className="zx-position-toolbar">
          <div className="zx-position-tabs">
            {(["all", "paper", "live"] as const).map((value) => (
              <button
                key={value}
                aria-pressed={mode === value}
                className={mode === value ? "is-active" : ""}
                onClick={() => setMode(value)}
              >
                {value === "all" ? "All" : value === "paper" ? "Paper" : "Live"}
              </button>
            ))}
          </div>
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

        {(["paper","live"] as const).filter(group=>mode==="all"||mode===group).map(group=><section key={group} className="x1-luxury-panel space-y-3"><h3>{group==="paper"?"Paper positions · Simulation":"Live positions · Broker accounts"}</h3><div className="zx-position-grid">
          {visible.filter(row=>row.mode===group).map((row) => {
            const key = `${row.mode}-${row.broker}-${row.id}`;
            const canExit = row.exitKind !== "none";
            return (
              <article className="zx-position-card" key={key}>
                <div className="zx-position-card__top">
                  <div>
                    <strong>{row.symbol || "Unknown"}</strong>
                    <div className="zx-position-meta">
                      <span className="data-badge">{row.mode === "paper" ? "PAPER" : "REAL"}</span>
                      <span>{row.broker}</span>
                      <span>{row.market}</span>
                      <span>{row.side}</span>
                    </div>
                  </div>
                  <strong data-tone={row.pnl >= 0 ? "profit" : "loss"}>
                    {row.pnl >= 0 ? "+" : ""}{row.pnl.toFixed(2)}
                  </strong>
                </div>

                <div className="zx-position-metrics">
                  <div><small>Quantity</small><strong>{row.quantity}</strong></div>
                  <div><small>Entry</small><strong>{row.entry || "—"}</strong></div>
                  <div><small>Current</small><strong>{row.mark || "—"}</strong></div>
                  <div><small>SL / Target</small><strong>{row.stopLoss ?? "—"} / {row.target ?? "—"}</strong></div>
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
                      {row.market === "Crypto Wallet"
                        ? "Wallet holding; use CoinDCX spot trading to sell it."
                        : "Provider did not return a safe exit reference."}
                    </small>
                  )}
                </div>
              </article>
            );
          })}
        </div>{!visible.some(row=>row.mode===group)&&<p>No positions returned for this workspace.</p>}</section>)}

        {!visible.length ? (
          <div className="zx-position-empty">
            No positions returned. Check account connectivity before treating this as an empty ledger.
          </div>
        ) : null}
      </section>
    </div>
  );
}
