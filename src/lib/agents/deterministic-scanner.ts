import { executableQuote } from "@/lib/market-data/executable-quote";
import "server-only";
import { quoteStore } from "@/lib/market/quote-store";
import { loadMarketFeatures } from "./market-features";
import { getCalibratedProbability } from "./calibration";
export type ScanDirection = "long-watch" | "short-watch" | "neutral";
export type OpportunityTradePlan = {
  side: "buy" | "sell" | "none";
  entry: number | null;
  stopLoss: number | null;
  targets: number[];
  support: number | null;
  resistance: number | null;
  instrumentId: string | null;
  executionSymbol: string | null;
  trailing: {
    enabled: boolean;
    trigger: number | null;
    distance: number | null;
    rule?: string;
  };
  riskReward: number | null;
  qualityScore: number;
  maxLossPercent: number | null;
  maxProfitPercent: number | null;
  validityMinutes: number;
  invalidation: string;
  timeframe?: string;
  regime?: string;
  setupKey?: string;
  rawScore?: number;
  probability?: number | null;
  probabilityLow?: number | null;
  probabilityHigh?: number | null;
  probabilitySample?: number;
  probabilityState?: "calibrated" | "collecting";
  indicators?: Record<string, number | string | null>;
};
export type ScanOpportunity = {
  symbol: string;
  price: number;
  direction: ScanDirection;
  confidence: number;
  reason: string;
  source: string;
  requiresUserApproval: true;
  tradePlan: OpportunityTradePlan;
};
const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
function round(v: number, p: number) {
  return Number(v.toFixed(p < 1 ? 6 : p < 100 ? 4 : 2));
}
function executionSymbol(symbol: string, id: string) {
  return (
    id
      .replace(/^upstox:/i, "")
      .replace(/^coindcx(?:-futures)?:/i, "")
      .replace(/^forex:/i, "") || symbol
  );
}
function marketFor(id: string, symbol: string) {
  const v = id.toLowerCase();
  if (v.startsWith("forex:")) return "forex";
  if (v.startsWith("coindcx") || symbol.toUpperCase().includes("USDT"))
    return "crypto";
  return "india";
}
function neutralPlan(id: string | null = null): OpportunityTradePlan {
  return {
    side: "none",
    entry: null,
    stopLoss: null,
    targets: [],
    support: null,
    resistance: null,
    instrumentId: id,
    executionSymbol: null,
    trailing: { enabled: false, trigger: null, distance: null },
    riskReward: null,
    qualityScore: 0,
    maxLossPercent: null,
    maxProfitPercent: null,
    validityMinutes: 10,
    invalidation: "No qualified directional setup.",
    timeframe: "5m",
    regime: "unknown",
    setupKey: "structure-momentum",
    probability: null,
    probabilityLow: null,
    probabilityHigh: null,
    probabilitySample: 0,
    probabilityState: "collecting",
  };
}
function baseOpportunity(
  q: Awaited<ReturnType<typeof quoteStore.list>>[number],
): ScanOpportunity {
  const price = Number(q.price),
    open = Number(q.open || price),
    high = Number(q.high || price),
    low = Number(q.low || price),
    prev = Number(q.previousClose || price),
    sessionPct = Number(q.changePercent || 0),
    range = Math.max(high - low, price * 0.0015),
    rangePct = (range / Math.max(price, 1e-9)) * 100,
    pos = range > 0 ? clamp((price - low) / range, 0, 1) : 0.5,
    fromOpen = ((price - open) / Math.max(open, 1e-9)) * 100,
    fromPrev = ((price - prev) / Math.max(prev, 1e-9)) * 100,
    id = String(q.instrumentId || q.symbol || ""),
    sd = Math.sign(sessionPct),
    od = Math.sign(fromOpen),
    pd = Math.sign(fromPrev),
    rd = pos >= 0.58 ? 1 : pos <= 0.42 ? -1 : 0,
    long = [sd, od, pd, rd].filter((v) => v > 0).length,
    short = [sd, od, pd, rd].filter((v) => v < 0).length;
  const raw =
      clamp(sessionPct, -3, 3) * 1.45 +
      clamp(fromOpen, -2, 2) * 1.2 +
      clamp(fromPrev, -2, 2) * 0.9 +
      (pos - 0.5) * 4.4,
    threshold = clamp(rangePct * 0.55, 1.25, 2.5),
    direction: ScanDirection =
      raw >= threshold && long >= 3
        ? "long-watch"
        : raw <= -threshold && short >= 3
          ? "short-watch"
          : "neutral",
    strength = Math.abs(raw),
    quality = clamp(
      Math.round(
        52 +
          Math.min(18, strength * 3.2) +
          Math.min(10, Math.abs(sessionPct) * 1.5) +
          Math.max(long, short) * 4,
      ),
      0,
      94,
    ),
    confidence =
      direction === "neutral"
        ? Math.min(69, quality)
        : clamp(Math.max(70, quality), 70, 88);
  if (direction === "neutral" || quality < 74) {
    const aligned = Math.max(long, short),
      developing = quality >= 60 && aligned >= 2 && strength >= 0.8,
      bias = raw >= 0;
    return {
      symbol: q.symbol,
      price,
      direction: "neutral",
      confidence: developing
        ? clamp(Math.max(55, quality - 5), 55, 69)
        : Math.min(54, confidence),
      reason: developing
        ? `DEVELOPING ${bias ? "LONG" : "SHORT"}: ${aligned}/4 quote factors aligned · quality ${quality}. Historical structure confirmation pending.`
        : "NO TRADE: insufficient directional alignment/quality.",
      source: q.source,
      requiresUserApproval: true,
      tradePlan: {
        ...neutralPlan(id),
        support: developing ? round(low + range * 0.16, price) : null,
        resistance: developing ? round(high - range * 0.16, price) : null,
        qualityScore: quality,
        executionSymbol: executionSymbol(q.symbol, id),
        validityMinutes: 3,
        rawScore: Number(raw.toFixed(3)),
      },
    };
  }
  const isLong = direction === "long-watch",
    support = low + range * 0.16,
    resistance = high - range * 0.16,
    minRisk = (price * clamp(rangePct * 0.28, 0.3, 1.2)) / 100,
    structureStop = isLong ? support : resistance;
  let stop = isLong
      ? Math.min(structureStop, price - minRisk)
      : Math.max(structureStop, price + minRisk),
    risk = Math.abs(price - stop);
  const maxRisk = price * 0.018;
  if (risk > maxRisk) {
    risk = maxRisk;
    stop = isLong ? price - risk : price + risk;
  }
  const riskPct = (risk / price) * 100;
  return {
    symbol: q.symbol,
    price,
    direction,
    confidence,
    reason: `${isLong ? "Bullish" : "Bearish"} preliminary setup · ${isLong ? long : short}/4 quote factors aligned · historical confirmation required.`,
    source: q.source,
    requiresUserApproval: true,
    tradePlan: {
      side: isLong ? "buy" : "sell",
      entry: round(price, price),
      stopLoss: round(stop, price),
      targets: [round(4 * round(price, price) - 3 * round(stop, price), price)],
      support: round(support, price),
      resistance: round(resistance, price),
      instrumentId: id,
      executionSymbol: executionSymbol(q.symbol, id),
      trailing: {
        enabled: true,
        trigger: round(isLong ? price + risk : price - risk, price),
        distance: round(risk, price),
      },
      riskReward: 3,
      qualityScore: quality,
      maxLossPercent: Number(riskPct.toFixed(2)),
      maxProfitPercent: Number((riskPct * 3).toFixed(2)),
      validityMinutes: strength >= 4.5 ? 15 : strength >= 3.2 ? 22 : 30,
      invalidation: isLong
        ? "Invalidate below validated support/stop."
        : "Invalidate above validated resistance/stop.",
      timeframe: "5m",
      regime: "unknown",
      setupKey: "structure-momentum",
      rawScore: Number(raw.toFixed(3)),
      probability: null,
      probabilityLow: null,
      probabilityHigh: null,
      probabilitySample: 0,
      probabilityState: "collecting",
    },
  };
}
async function enhance(c: ScanOpportunity): Promise<ScanOpportunity> {
  const p = c.tradePlan;
  if (!p.instrumentId || p.qualityScore < 60) return c;
  try {
    const f = await loadMarketFeatures(p.instrumentId, "5m");
    if (f.count < 50)
      return {
        ...c,
        reason: `${c.reason} Historical sample is still building (${f.count} candles).`,
        tradePlan: {
          ...p,
          regime: f.regime,
          indicators: {
            ema20: f.ema20,
            ema50: f.ema50,
            rsi14: f.rsi14,
            atr14: f.atr14,
            vwap: f.vwap,
          },
        },
      };
    const intended =
        p.side !== "none"
          ? p.side
          : c.reason.includes("SHORT")
            ? "sell"
            : "buy",
      trendAgree =
        intended === "buy" ? f.regime !== "downtrend" : f.regime !== "uptrend",
      rsiAgree =
        f.rsi14 == null
          ? true
          : intended === "buy"
            ? f.rsi14 >= 42 && f.rsi14 <= 74
            : f.rsi14 <= 58 && f.rsi14 >= 26,
      vwapAgree =
        f.vwap == null || f.last == null
          ? true
          : intended === "buy"
            ? f.last >= f.vwap
            : f.last <= f.vwap;
    const quality = clamp(
      p.qualityScore +
        (trendAgree ? 4 : -9) +
        (rsiAgree ? 3 : -5) +
        (vwapAgree ? 2 : -3),
      0,
      96,
    );
    if (p.side === "none" || c.direction === "neutral")
      return {
        ...c,
        tradePlan: {
          ...p,
          qualityScore: quality,
          regime: f.regime,
          indicators: {
            ema20: f.ema20,
            ema50: f.ema50,
            rsi14: f.rsi14,
            atr14: f.atr14,
            vwap: f.vwap,
          },
        },
      };
    if (
      !trendAgree ||
      f.structure !== p.side ||
      f.regime === "range" ||
      f.regime === "unknown" ||
      !rsiAgree ||
      !vwapAgree ||
      quality < 74
    )
      return {
        ...c,
        direction: "neutral",
        confidence: Math.min(69, quality),
        reason: `NO TRADE: live quote setup failed historical ${f.regime} confirmation (quality ${quality}).`,
        tradePlan: {
          ...neutralPlan(p.instrumentId),
          qualityScore: quality,
          support: f.support,
          resistance: f.resistance,
          executionSymbol: p.executionSymbol,
          regime: f.regime,
          rawScore: p.rawScore,
          indicators: {
            ema20: f.ema20,
            ema50: f.ema50,
            rsi14: f.rsi14,
            atr14: f.atr14,
            vwap: f.vwap,
          },
        },
      };
    const price = c.price,
      isLong = p.side === "buy",
      atrRisk = Math.max(Number(f.atr14 ?? 0) * 1.15, price * 0.0025),
      support = Number(f.support ?? p.support ?? price - atrRisk),
      resistance = Number(f.resistance ?? p.resistance ?? price + atrRisk),
      structureStop = isLong
        ? Math.min(support, price - atrRisk)
        : Math.max(resistance, price + atrRisk),
      maxRisk = price * 0.018,
      stop = isLong
        ? Math.max(price - maxRisk, structureStop)
        : Math.min(price + maxRisk, structureStop),
      risk = Math.abs(price - stop);
    if (!(risk > 0) || Math.abs(price - structureStop) > maxRisk) return c;
    const riskPct = (risk / price) * 100,
      setupKey = `retest-v2-${f.regime}`,
      cal = await getCalibratedProbability({
        instrumentId: p.instrumentId,
        market: marketFor(p.instrumentId, c.symbol),
        timeframe: "5m",
        side: p.side,
        setupKey,
        regime: f.regime,
        rawScore: Number(p.rawScore ?? quality),
      });
    return {
      ...c,
      confidence: clamp(Math.max(70, quality), 70, 92),
      reason: `${isLong ? "LONG" : "SHORT"} · 5m ${isLong ? "higher highs and lows" : "lower highs and lows"} · ${f.regime} · RSI ${f.rsi14?.toFixed(1) ?? "—"} · EMA20/50 confirmed · ATR-defined risk · Zerion suggested 1:3.${cal.probability != null ? ` Calibrated probability ${cal.probability}% (n=${cal.sample}, 95% ${cal.low}-${cal.high}%).` : ` Probability collecting (n=${cal.sample}/${cal.minimumSample}).`}`,
      tradePlan: {
        ...p,
        entry: round(price, price),
        stopLoss: round(stop, price),
        targets: [
          round(4 * round(price, price) - 3 * round(stop, price), price),
        ],
        support: round(support, price),
        resistance: round(resistance, price),
        riskReward: 3,
        qualityScore: quality,
        maxLossPercent: Number(riskPct.toFixed(2)),
        maxProfitPercent: Number((riskPct * 3).toFixed(2)),
        regime: f.regime,
        setupKey,
        probability: cal.probability,
        probabilityLow: cal.low,
        probabilityHigh: cal.high,
        probabilitySample: cal.sample,
        probabilityState: cal.state,
        indicators: {
          ema20: f.ema20,
          ema50: f.ema50,
          rsi14: f.rsi14,
          atr14: f.atr14,
          vwap: f.vwap,
        },
        trailing: {
          enabled: true,
          trigger: round(isLong ? price + risk : price - risk, price),
          distance: round(risk, price),
          rule: "Paper protects entry at 1R and locks 1R at 2R.",
        },
      },
    };
  } catch {
    return c;
  }
}
export async function deterministicMarketScan(
  symbols: string[],
): Promise<ScanOpportunity[]> {
  const quotes = await quoteStore.list(symbols, "scanner"),
    base = quotes.filter((q) => executableQuote(q)).map(baseOpportunity),
    ranked = base
      .map((c, i) => ({ c, i }))
      .filter((x) => x.c.tradePlan.qualityScore >= 60)
      .sort((a, b) => b.c.tradePlan.qualityScore - a.c.tradePlan.qualityScore)
      .slice(0, 24),
    enhanced = new Map<number, ScanOpportunity>();
  await Promise.all(
    ranked.map(async (x) => enhanced.set(x.i, await enhance(x.c))),
  );
  return base
    .map((c, i) => enhanced.get(i) ?? c)
    .sort((a, b) =>
      a.direction === "neutral" && b.direction !== "neutral"
        ? 1
        : b.direction === "neutral" && a.direction !== "neutral"
          ? -1
          : b.tradePlan.qualityScore - a.tradePlan.qualityScore ||
            b.confidence - a.confidence,
    );
}
