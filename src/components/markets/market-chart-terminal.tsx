"use client";
import { useTradingMode } from "@/components/mobile/trading-mode";
import { ChartDirectory } from "./chart-directory";
import { Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ZerionProviderChart } from "@/components/markets/zerion-provider-chart";
import { ChartExecutionPanel } from "@/components/markets/chart-execution-panel";
import type { ChartPriceLine } from "@/components/charts/zerion-pro-chart";
import { useZerionMarketStream } from "@/hooks/use-zerion-market-stream";
import { positionPnl } from "@/lib/charts/position-pnl";
import type { MarketInstrument, Timeframe } from "@/types/market";
const frames: Timeframe[] = ["1m", "3m", "5m", "15m", "30m", "1h", "1d"];
import { chartMatch, chartSearch } from "@/lib/market/core-chart";
import { symbolKey as clean } from "@/config/core-symbols";
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const rec = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const chartable = (x: MarketInstrument) =>
  x.market === "forex"
    ? x.id.startsWith("forex:")
    : !(
        x.market.startsWith("indian-") ||
        x.market === "commodity" ||
        x.market === "etf"
      ) ||
      (x.id.startsWith("upstox:") && x.providerAvailability !== "unavailable");
type Paper = {
  paperRate?: number;
  instrumentId?: string;
  id: string;
  symbol: string;
  quantity: number;
  averagePrice: number;
  stopLoss?: number;
  targetPrice?: number;
  unrealizedPnl: number;
};
export function MarketChartTerminal() {
  const router = useRouter(),
    params = useSearchParams(),
    initialId = params.get("instrument") ?? "",
    initialSymbol = params.get("symbol") ?? "",
    rawTf = params.get("tf") as Timeframe | null;
  const [query, setQuery] = useState(initialSymbol || ""),
    [selected, setSelected] = useState<MarketInstrument | null>(null),
    [results, setResults] = useState<MarketInstrument[]>([]),
    [searching, setSearching] = useState(false),
    [timeframe, setTimeframe] = useState<Timeframe>(
      frames.includes(rawTf as Timeframe) ? (rawTf as Timeframe) : "5m",
    );
  useEffect(() => {
    setTimeframe(rawTf && frames.includes(rawTf) ? rawTf : "5m");
  }, [rawTf]);
  const { mode } = useTradingMode();
  const [paper, setPaper] = useState<Paper[]>([]),
    [upstox, setUpstox] = useState<Record<string, unknown>[]>([]),
    [mt5, setMt5] = useState<Record<string, unknown>[]>([]),
    [cdx, setCdx] = useState<Record<string, unknown>[]>([]),
    [ctx, setCtx] = useState<Record<string, unknown>>({}),
    [httpMark, setHttpMark] = useState<{ id: string; price: number } | null>(
      null,
    ),
    [exitBusy, setExitBusy] = useState(""),
    [exitMessage, setExitMessage] = useState("");
  const refresh = useCallback(async () => {
    await Promise.all([
      mode === "paper" &&
        fetch("/api/paper/positions", { cache: "no-store" })
          .then((r) => r.json())
          .then((b) => setPaper(Array.isArray(b.data) ? b.data : []))
          .catch(() => {}),
      mode === "live" &&
        fetch("/api/live/account?broker=upstox", { cache: "no-store" })
          .then((r) => r.json())
          .then((b) =>
            setUpstox(
              Array.isArray(b.data?.positions?.data)
                ? b.data.positions.data
                : [],
            ),
          )
          .catch(() => {}),
      mode === "live" &&
        fetch("/api/live/account?broker=exness-mt5", { cache: "no-store" })
          .then((r) => r.json())
          .then((b) =>
            setMt5(
              b.data?.environment === "real" &&
                Array.isArray(b.data?.positions?.positions)
                ? b.data.positions.positions
                : [],
            ),
          )
          .catch(() => {}),
      mode === "live" &&
        fetch("/api/live/account?broker=coindcx", { cache: "no-store" })
          .then((r) => r.json())
          .then((b) =>
            setCdx(
              Array.isArray(b.data?.futuresPositions)
                ? b.data.futuresPositions
                : [],
            ),
          )
          .catch(() => {}),
    ]);
  }, [mode]);
  useEffect(() => {
    if (!selected) return;
    void refresh();
    const t = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 10000);
    return () => clearInterval(t);
  }, [refresh, selected]);
  function choose(x: MarketInstrument) {
    if (!chartable(x)) {
      setExitMessage(
        "This instrument is temporarily unavailable. Choose another.",
      );
      return;
    }
    setExitMessage("");
    setSelected(x);
    setQuery(x.symbol);
    setResults([]);
    router.push(
      `/dashboard/charts?${new URLSearchParams({ instrument: x.id, symbol: x.symbol, tf: timeframe })}`,
      { scroll: false },
    );
  }
  useEffect(() => {
    const c = new AbortController(),
      symbol = initialSymbol || initialId || "";
    setSelected(null);
    setQuery(symbol);
    setResults([]);
    setCtx({});
    if (!symbol) return;
    fetch(
      /^upstox:(NSE|BSE|MCX)_/.test(initialId)
        ? "/api/markets/catalogue?instrument=" + encodeURIComponent(initialId)
        : chartSearch(symbol),
      { cache: "no-store", signal: c.signal },
    )
      .then((r) => r.json())
      .then(async (b) => {
        let hit = chartMatch(b.data ?? [], symbol, initialId);
        if (!hit && !c.signal.aborted && initialId.startsWith("upstox:")) {
          const fallback = await fetch(chartSearch(symbol), {
            cache: "no-store",
            signal: c.signal,
          });
          hit = chartMatch(
            (await fallback.json()).data ?? [],
            symbol,
            initialId,
          );
        }
        if (!c.signal.aborted && hit) {
          setSelected(hit);
          setQuery((old) => (old === symbol ? hit.symbol : old));
        }
      })
      .catch(() => {});
    return () => c.abort();
  }, [initialId, initialSymbol]);
  useEffect(() => {
    const v = query.trim();
    if (v === selected?.symbol || v.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const c = new AbortController(),
      t = setTimeout(async () => {
        setSearching(true);
        try {
          const options = { cache: "no-store" as const, signal: c.signal };
          const sources = [
            "/api/markets/search?q=",
            "/api/markets/catalogue?q=",
          ];
          const hits = new Map<string, MarketInstrument>();
          await Promise.allSettled(
            sources.map(async (url) => {
              const r = await fetch(url + encodeURIComponent(v), options),
                b = await r.json();
              if (c.signal.aborted || !r.ok || !Array.isArray(b.data)) return;
              for (const x of b.data as MarketInstrument[])
                if (chartable(x)) hits.set(x.id, x);
              setResults(
                Array.from(hits.values()).sort(
                  (a, b) =>
                    Number(clean(b.symbol) === clean(v)) -
                    Number(clean(a.symbol) === clean(v)),
                ),
              );
            }),
          );
        } catch {
          if (!c.signal.aborted) setResults([]);
        } finally {
          if (!c.signal.aborted) setSearching(false);
        }
      }, 180);
    return () => {
      c.abort();
      clearTimeout(t);
    };
  }, [query, selected]);
  function tf(x: Timeframe) {
    setTimeframe(x);
    router.replace(
      `/dashboard/charts?${new URLSearchParams({ instrument: selected?.id ?? initialId, symbol: selected?.symbol ?? initialSymbol ?? "NIFTY 50", tf: x })}`,
      { scroll: false },
    );
  }
  const keys = useMemo(() => (selected ? [selected.id] : []), [selected]),
    quotes = useZerionMarketStream(keys),
    tick = selected ? quotes[selected.id.toUpperCase()] : undefined,
    ws =
      tick && !tick.delayed && Date.now() - Date.parse(tick.timestamp) < 20000
        ? tick.price
        : null;
  useEffect(() => {
    if (!selected) return;
    let stop = false;
    const f = async () => {
      try {
        const r = await fetch(
            `/api/markets/${encodeURIComponent(selected.id)}/quote`,
            { cache: "no-store" },
          ),
          b = await r.json();
        if (
          !stop &&
          r.ok &&
          b.data?.instrumentId?.toUpperCase() === selected.id.toUpperCase() &&
          b.data?.delayed === false &&
          Date.now() - Date.parse(b.data.timestamp) < 20000 &&
          num(b.data?.price) > 0
        )
          setHttpMark({ id: selected.id, price: num(b.data.price) });
        else if (!stop) setHttpMark(null);
      } catch {
        if (!stop) setHttpMark(null);
      }
    };
    void f();
    const t = setInterval(() => {
      if (!document.hidden) void f();
    }, 6000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [selected]);
  const mark =
    ws ?? (selected && httpMark?.id === selected.id ? httpMark.price : null);
  useEffect(() => {
    const s = selected?.symbol;
    if (!s) return;
    let stop = false;
    const f = async () => {
      try {
        const r = await fetch(
            `/api/chart/context?mode=${mode}&symbol=${encodeURIComponent(s)}`,
            { cache: "no-store" },
          ),
          b = await r.json();
        if (!stop && r.ok) setCtx(b.data ?? {});
      } catch {}
    };
    void f();
    const t = setInterval(() => {
      if (!document.hidden) void f();
    }, 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [mode, initialSymbol, selected]);
  const analysis = useMemo(() => {
    const o = rec(ctx.opportunity),
      a = rec(o.analysis),
      p = rec(a.tradePlan),
      pr = rec(ctx.proposal),
      op = rec(pr.order_payload);
    return {
      direction: String(o.direction ?? p.side ?? "").toUpperCase(),
      reason: String(o.reason ?? ""),
      confidence: num(o.confidence),
      entry: num(p.entry ?? op.entry),
      stop: num(p.stopLoss ?? op.stopLoss),
      target: num(
        (Array.isArray(p.targets) ? p.targets[0] : undefined) ?? op.takeProfit,
      ),
      support: num(p.support ?? op.support),
      resistance: num(p.resistance ?? op.resistance),
      quantity: num(op.quantity),
      strategy: String(
        o.strategy ??
          a.strategy ??
          p.strategy ??
          pr.strategy_id ??
          "Zerion multi-factor structure + momentum",
      ),
    };
  }, [ctx]);
  const lines = useMemo<ChartPriceLine[]>(() => {
    const s = clean(selected?.symbol ?? ""),
      a: ChartPriceLine[] = [];
    if (!selected) return a;
    if (mode === "paper")
      paper
        .filter(
          (p) =>
            (p.instrumentId
              ? p.instrumentId.toLowerCase() === selected.id.toLowerCase()
              : clean(p.symbol) === s) && p.quantity !== 0,
        )
        .forEach((p) => {
          const rate = p.paperRate ?? 1;
          a.push({
            id: `p-${p.id}`,
            price: p.averagePrice / rate,
            label: "Paper entry",
            kind: "entry",
            pnl: positionPnl(
              mark == null ? null : mark * rate,
              p.averagePrice,
              p.quantity,
              p.unrealizedPnl,
            ),
            exit: {
              mode: "paper",
              positionId: p.id,
              symbol: p.symbol,
              quantity: p.quantity,
            },
          });
          if (p.stopLoss)
            a.push({
              id: `ps-${p.id}`,
              price: p.stopLoss / rate,
              label: "SL",
              kind: "stop",
            });
          if (p.targetPrice)
            a.push({
              id: `pt-${p.id}`,
              price: p.targetPrice / rate,
              label: "Target",
              kind: "target",
            });
        });
    if (mode === "live" && selected.id.startsWith("upstox:"))
      upstox.forEach((r, i) => {
        if (
          clean(
            String(r.trading_symbol ?? r.tradingsymbol ?? r.symbol ?? ""),
          ) !== s
        )
          return;
        const q = num(r.quantity ?? r.net_quantity),
          e = num(r.average_price ?? r.buy_price),
          token = String(r.instrument_token ?? r.instrument_key ?? "");
        if (token && selected.id !== "upstox:" + token) return;
        if (q && e)
          a.push({
            id: `u-${i}`,
            price: e,
            label: "Upstox entry",
            kind: "entry",
            pnl: positionPnl(mark, e, q, num(r.pnl ?? r.unrealised)),
            exit: token
              ? {
                  mode: "live",
                  broker: "upstox",
                  positionId: token,
                  instrumentToken: token,
                  symbol: String(r.trading_symbol ?? r.symbol ?? ""),
                  quantity: q,
                  product: String(r.product ?? "I"),
                }
              : undefined,
          });
      });
    if (mode === "live" && selected.market === "forex")
      mt5.forEach((r, i) => {
        if (clean(String(r.symbol ?? "")) !== s) return;
        const vol = num(r.volume),
          q = vol * (num(r.type) === 1 ? -1 : 1),
          e = num(r.price_open),
          ticket = num(r.ticket);
        if (vol && e)
          a.push({
            id: `m-${i}`,
            price: e,
            label: "MT5 entry",
            kind: "entry",
            pnl: r.profit == null ? undefined : num(r.profit),
            exit: ticket
              ? {
                  mode: "live",
                  broker: "exness-mt5",
                  positionId: String(ticket),
                  ticket,
                  volume: vol,
                  symbol: String(r.symbol ?? ""),
                }
              : undefined,
          });
        if (num(r.sl))
          a.push({
            id: `ms-${i}`,
            price: num(r.sl),
            label: "SL",
            kind: "stop",
          });
        if (num(r.tp))
          a.push({
            id: `mt-${i}`,
            price: num(r.tp),
            label: "Target",
            kind: "target",
          });
      });
    if (mode === "live" && selected.id.startsWith("coindcx-futures:"))
      cdx.forEach((r, i) => {
        if (selected.id !== "coindcx-futures:" + r.pair) return;
        const q = num(r.active_pos),
          e = num(r.avg_price),
          id = String(r.id ?? "");
        if (q && e)
          a.push({
            id: `c-${i}`,
            price: e,
            label: "CoinDCX futures",
            kind: "entry",
            pnl: mark == null ? undefined : positionPnl(mark, e, q, 0),
            exit: id
              ? {
                  mode: "live",
                  broker: "coindcx",
                  positionId: id,
                  symbol: String(r.pair ?? ""),
                  quantity: q,
                }
              : undefined,
          });
        if (num(r.stop_loss_trigger))
          a.push({
            id: `cs-${i}`,
            price: num(r.stop_loss_trigger),
            label: "SL",
            kind: "stop",
          });
        if (num(r.take_profit_trigger))
          a.push({
            id: `ct-${i}`,
            price: num(r.take_profit_trigger),
            label: "Target",
            kind: "target",
          });
      });
    if (analysis.support)
      a.push({
        id: "support",
        price: analysis.support,
        label: "Support",
        kind: "support",
      });
    if (analysis.resistance)
      a.push({
        id: "resistance",
        price: analysis.resistance,
        label: "Resistance",
        kind: "resistance",
      });
    if (analysis.entry && !a.some((x) => x.kind === "entry"))
      a.push({
        id: "ai-entry",
        price: analysis.entry,
        label: `${analysis.direction || "AI"} entry`,
        kind: "entry",
        pnl: analysis.quantity
          ? positionPnl(
              mark,
              analysis.entry,
              (analysis.direction === "SELL" || analysis.direction === "SHORT"
                ? -1
                : 1) * analysis.quantity,
              0,
            )
          : undefined,
      });
    if (analysis.stop && !a.some((x) => x.kind === "stop"))
      a.push({
        id: "ai-sl",
        price: analysis.stop,
        label: "Setup SL",
        kind: "stop",
      });
    if (analysis.target && !a.some((x) => x.kind === "target"))
      a.push({
        id: "ai-tp",
        price: analysis.target,
        label: "Setup target",
        kind: "target",
      });
    if (analysis.support && analysis.resistance > analysis.support) {
      const d = analysis.resistance - analysis.support;
      [0.236, 0.382, 0.5, 0.618, 0.786].forEach((x) =>
        a.push({
          id: `fib-${x}`,
          price: analysis.support + d * x,
          label: `Fib ${(x * 100).toFixed(1)}%`,
          kind: "fib",
        }),
      );
    }
    return a;
  }, [mode, analysis, cdx, mark, mt5, paper, selected, upstox]);
  async function exit(line: ChartPriceLine) {
    if (!line.exit || line.exit.mode !== mode || exitBusy) return;
    if (
      !window.confirm(
        `Exit ${mode.toUpperCase()} ${line.exit.symbol ?? "position"} now?`,
      )
    )
      return;
    setExitBusy(line.id);
    try {
      let r: Response;
      if (line.exit.mode === "paper")
        r = await fetch("/api/paper/positions/close", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ positionId: line.exit.positionId }),
        });
      else if (line.exit.broker === "exness-mt5")
        r = await fetch("/api/live/positions/exit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            broker: "exness-mt5",
            ticket: line.exit.ticket,
            volume: line.exit.volume,
          }),
        });
      else if (line.exit.broker === "coindcx")
        r = await fetch("/api/live/positions/exit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            broker: "coindcx",
            positionId: line.exit.positionId,
          }),
        });
      else
        r = await fetch("/api/live/positions/exit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            broker: "upstox",
            instrumentToken: line.exit.instrumentToken,
            quantity: line.exit.quantity,
            product: line.exit.product,
          }),
        });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) {
        setExitMessage(b.error?.message ?? "Exit failed");
        return;
      }
      setExitMessage("Position exit submitted.");
      await refresh();
    } catch {
      setExitMessage(
        "Unable to confirm the exit. Check your positions before retrying.",
      );
    } finally {
      setExitBusy("");
    }
  }
  return (
    <div className="zx-chart-workspace space-y-4">
      <section className="zt-command">
        <div className="relative zx-chart-search">
          <Search className="h-4 w-4" />
          <input
            aria-label="Search markets"
            onFocus={(e) => e.target.select()}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setResults([]);
            }}
            placeholder="Search stocks, indices, forex or crypto"
          />
          {searching ? (
            <span className="zx-chart-muted">Searching…</span>
          ) : null}
          {results.length && (!selected || query !== selected.symbol) ? (
            <div className="zx-chart-results">
              {results.slice(0, 80).map((x) => (
                <button
                  key={x.id}
                  className="zx-chart-result"
                  disabled={!chartable(x)}
                  title={!chartable(x) ? "Instrument unavailable" : ""}
                  onClick={() => choose(x)}
                >
                  <span>
                    <strong>{x.symbol}</strong>
                    <small>
                      {x.displayName}
                      {!chartable(x) ? " · provider unavailable" : ""}
                    </small>
                  </span>
                  <span className="zx-chart-result-meta">
                    {x.exchange}
                    <br />
                    {x.market.replaceAll("-", " ")}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {selected && (
          <div className="zx-chart-timeframes">
            {frames.map((x) => (
              <button
                key={x}
                onClick={() => tf(x)}
                aria-pressed={timeframe === x}
                className={timeframe === x ? "is-active" : ""}
              >
                {x}
              </button>
            ))}
          </div>
        )}
      </section>
      {exitMessage ? (
        <div className="zx-chart-exit-message">{exitMessage}</div>
      ) : null}
      {selected ? (
        <section className="zt-selected">
          <ZerionProviderChart
            instrument={selected}
            symbol={selected?.symbol ?? (initialSymbol || "")}
            timeframe={timeframe}
            height={720}
            priceLines={lines}
            exitBusyId={exitBusy}
            onExitPriceLine={exit}
          />
          <ChartExecutionPanel
            key={mode + selected.id}
            instrument={selected}
            markPrice={mark}
            onSubmitted={() => void refresh()}
          />
        </section>
      ) : initialSymbol || initialId ? (
        <p role="status">
          {searching
            ? "Finding instrument…"
            : "Select a matching instrument or search again."}
        </p>
      ) : (
        <ChartDirectory />
      )}
    </div>
  );
}
