import "server-only";
import { executableQuote } from "@/lib/market-data/executable-quote";
import { adminInsert, adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { loadMarketCandles } from "@/lib/market-data/candle-service";
import { quoteStore } from "@/lib/market/quote-store";
import { retestPath } from "./retest-path";
async function withdraw(id: unknown) {
  await adminRest(
    "agent_opportunities?status=eq.active&id=eq." +
      encodeURIComponent(String(id)),
    { method: "PATCH", body: JSON.stringify({ status: "expired" }) },
  );
}
import { firstTouch } from "./signal-outcome-path";
import { calibrationMinimumSample } from "./calibration";
type Row = Record<string, unknown>;
export type SignalRegistration = {
  opportunityId: string;
  symbol: string;
  side: "buy" | "sell";
  entry: number;
  stopLoss: number;
  target: number;
  confidence: number;
  qualityScore: number;
  generatedAt: string;
  expiresAt: string;
  market?: string;
  instrumentId?: string | null;
  timeframe?: string;
  setupKey?: string;
  regime?: string;
  rawScore?: number;
};
export async function registerSignalOutcome(v: SignalRegistration) {
  await adminInsert("signal_outcomes", [
    {
      opportunity_id: v.opportunityId,
      symbol: v.symbol,
      side: v.side,
      entry_price: v.entry,
      stop_loss: v.stopLoss,
      target_price: v.target,
      confidence: v.confidence,
      quality_score: v.qualityScore,
      outcome: "open",
      generated_at: v.generatedAt,
      expires_at: v.expiresAt,
      market: v.market ?? "unknown",
      instrument_id: v.instrumentId ?? null,
      timeframe: v.timeframe ?? "5m",
      setup_key: v.setupKey ?? "structure-momentum",
      regime: v.regime ?? "unknown",
      raw_score: v.rawScore ?? v.qualityScore,
    },
  ]);
}
function num(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
export async function resolveOpenSignalOutcomes() {
  const open = (await adminSelect(
    "signal_outcomes",
    "outcome=eq.open&order=generated_at.asc&limit=80",
  ).catch(() => [])) as Row[];
  let resolved = 0,
    ambiguous = 0;
  const byInstrument = new Map<string, ReturnType<typeof loadMarketCandles>>();
  for (const row of open) {
    const id = String(row.id ?? ""),
      instrument = String(row.instrument_id ?? row.symbol ?? ""),
      side = String(row.side) === "sell" ? "sell" : "buy",
      stop = num(row.stop_loss),
      target = num(row.target_price),
      generated = Date.parse(String(row.generated_at ?? ""));
    if (!id || !instrument || !stop || !target) continue;
    const expires = Date.parse(String(row.expires_at ?? ""));
    const ended = Number.isFinite(expires) && expires <= Date.now();
    let candles = [] as Awaited<
      ReturnType<typeof loadMarketCandles>
    >["candles"];
    try {
      const job =
        byInstrument.get(instrument) ??
        loadMarketCandles(instrument, "1m", 900, "scanner");
      byInstrument.set(instrument, job);
      const loaded = await job;
      candles = loaded.candles.filter((c) => {
        const t = Date.parse(c.time);
        return (
          t >= generated &&
          t <= Date.now() &&
          (!Number.isFinite(expires) || t + 60000 <= expires)
        );
      });
    } catch {}
    if (String(row.setup_key).startsWith("retest-v2-")) {
      const path = retestPath(
        candles,
        generated,
        num(row.entry_price),
        stop,
        target,
      );
      if (path.kind === "pending" && !ended) continue;
      if (path.kind !== "open") {
        await adminRest(
          "signal_outcomes?outcome=eq.open&id=eq." + encodeURIComponent(id),
          {
            method: "PATCH",
            body: JSON.stringify({
              outcome: path.kind === "ambiguous" ? "ambiguous" : "expired",
              resolved_at: new Date().toISOString(),
            }),
          },
        );
        await withdraw(row.opportunity_id);
        resolved++;
        continue;
      }
      candles = path.bars;
    }
    let touch = firstTouch(candles, side, stop, target),
      lastPrice: number | null = candles.at(-1)?.close ?? null;
    if (!touch.touch && !ended) {
      const [q] = await quoteStore
        .list([instrument], "scanner")
        .catch(() => []);
      if (
        executableQuote(q, instrument) &&
        Date.parse(q.timestamp) >= generated
      ) {
        lastPrice = q.price;
        const stopHit = side === "buy" ? q.price <= stop : q.price >= stop,
          targetHit = side === "buy" ? q.price >= target : q.price <= target;
        if (stopHit) touch = { touch: "stop", price: stop, time: q.timestamp };
        else if (targetHit)
          touch = { touch: "target", price: target, time: q.timestamp };
      }
    }
    let outcome: string | null = null,
      r: number | null = null,
      first: string | null = null,
      resolvedPrice: number | null = null;
    if (touch.touch === "target") {
      outcome = "win";
      const risk = Math.abs(num(row.entry_price) - stop);
      r = risk > 0 ? Math.abs(target - num(row.entry_price)) / risk : null;
      first = "target";
      resolvedPrice = target;
    } else if (touch.touch === "stop") {
      outcome = "loss";
      r = -1;
      first = "stop";
      resolvedPrice = stop;
    } else if (touch.touch === "ambiguous") {
      outcome = "ambiguous";
      first = "ambiguous";
      ambiguous++;
    }
    if (!outcome && ended) outcome = "expired";
    if (!outcome) {
      if (lastPrice != null)
        await adminRest(
          `signal_outcomes?outcome=eq.open&id=eq.${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            body: JSON.stringify({ last_price: lastPrice }),
          },
        ).catch(() => {});
      continue;
    }
    await adminRest(
      `signal_outcomes?outcome=eq.open&id=eq.${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          outcome,
          r_multiple: r,
          last_price: lastPrice,
          first_touch: first,
          resolved_price: resolvedPrice,
          resolved_at: new Date().toISOString(),
        }),
      },
    ).catch(() => {});
    await withdraw(row.opportunity_id);
    resolved++;
  }
  return { checked: open.length, resolved, ambiguous };
}
export async function getSignalValidationSummary() {
  const rows = await adminSelect(
      "signal_outcomes",
      "outcome=in.(win,loss,expired,ambiguous)&order=resolved_at.desc&limit=1000",
    ).catch(() => []),
    wins = rows.filter((r) => r.outcome === "win").length,
    losses = rows.filter((r) => r.outcome === "loss").length,
    expired = rows.filter((r) => r.outcome === "expired").length,
    ambiguous = rows.filter((r) => r.outcome === "ambiguous").length,
    sample = wins + losses;
  return {
    sampleSize: sample,
    wins,
    losses,
    expired,
    ambiguous,
    winRate: sample ? Number(((wins / sample) * 100).toFixed(1)) : null,
    calibrated: sample >= calibrationMinimumSample,
    minimumSample: calibrationMinimumSample,
    minimumObservedWinRate: null,
  };
}
export function validationAllowsPublishing() {
  return true;
}
