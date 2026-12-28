import "server-only";
import { adminInsert, adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import type { ZerionScanResult } from "./types";
import {
  getSignalValidationSummary,
  registerSignalOutcome,
  resolveOpenSignalOutcomes,
} from "./signal-validation";
import {
  boundedSignalValidityMinutes,
  qualifiesForPublication,
} from "./signal-policy";
import {symbolKey as norm} from "@/config/core-symbols";
function inferMarket(symbol: string, instrumentId?: string | null) {
  const id = String(instrumentId ?? "").toLowerCase(),
    s = symbol.toUpperCase();
  if (id.startsWith("forex:") || s.includes("XAU") || s.includes("XAG"))
    return "forex";
  if (id.startsWith("coindcx") || s.includes("USDT") || s.includes("USDC"))
    return "crypto";
  return "india";
}
export async function persistScanOpportunities(result: ZerionScanResult) {
  await resolveOpenSignalOutcomes().catch(() => {});
  await adminRest("agent_opportunities?status=eq.active&expires_at=lte."+encodeURIComponent(new Date().toISOString()),{method:"PATCH",body:JSON.stringify({status:"expired"})});
  const validation = await getSignalValidationSummary().catch(() => ({
      sampleSize: 0,
      wins: 0,
      losses: 0,
      expired: 0,
      ambiguous: 0,
      winRate: null,
      calibrated: false,
      minimumSample: 40,
      minimumObservedWinRate: null,
    })),
    candidates = result.candidates.filter(qualifiesForPublication),
    active = await adminSelect(
      "agent_opportunities",
      "status=eq.active&select=*&limit=500",
    );
  const blocked=new Set(active.map(row=>norm(row.symbol)));
  const saved:Record<string,unknown>[]=[];
  for(const c of candidates){
    if(blocked.has(norm(c.symbol)))continue;
    blocked.add(norm(c.symbol));
    const
      generatedAt = new Date(result.scannedAt),
      validityMinutes = boundedSignalValidityMinutes(
        c.tradePlan.validityMinutes,
      ),
      expiresAt = new Date(
        generatedAt.getTime() + validityMinutes * 60000,
      ).toISOString(),
      market = inferMarket(c.symbol, c.tradePlan.instrumentId),
      analysis = {
        stages: result.stages,
        tradePlan: c.tradePlan,
        validation,
        probabilityPolicy: {
          calibratedProbability: c.tradePlan.probability ?? null,
          state: c.tradePlan.probabilityState ?? "collecting",
          sample: c.tradePlan.probabilitySample ?? 0,
          note: "Quality score is deterministic setup strength. Probability is shown only after empirical calibration.",
        },
        antiOvertrading: {
          entryLockedUntilResolution: true,
          multipleQualifiedSymbols: true,
          scanCadenceSeconds: 30,
          minimumConfidence: 70,
          minimumQualityScore: 74,
          suggestedMinimumRiskReward: 3,
        },
      };
    const row = {
        fingerprint: `${norm(c.symbol)}:${c.direction}:${Date.parse(result.scannedAt)}`,
        symbol: c.symbol,
        market,
        price: c.price,
        direction: c.direction,
        confidence: c.confidence,
        reason: c.reason,
        source: c.source,
        mode: result.mode,
        analysis,
        status: "active",
        requires_user_approval: true,
        generated_at: result.scannedAt,
        expires_at: expiresAt,
      },
      inserted = await adminInsert<Record<string, unknown>>(
        "agent_opportunities",
        [row],
      ).catch(error=>{
        if(String(error).includes("zerion_one_active_setup"))return [];
        throw error;
      }),
      item = inserted[0];
    if (!item) continue;

    if (item.id && c.tradePlan.side !== "none")
      await registerSignalOutcome({
        opportunityId: String(item.id),
        symbol: c.symbol,
        side: c.tradePlan.side,
        entry: Number(c.tradePlan.entry),
        stopLoss: Number(c.tradePlan.stopLoss),
        target: Number(c.tradePlan.targets[0]),
        confidence: c.confidence,
        qualityScore: c.tradePlan.qualityScore,
        generatedAt: result.scannedAt,
        expiresAt,
        market,
        instrumentId: c.tradePlan.instrumentId,
        timeframe: c.tradePlan.timeframe ?? "5m",
        setupKey: c.tradePlan.setupKey ?? "structure-momentum",
        regime: c.tradePlan.regime ?? "unknown",
        rawScore: Number(c.tradePlan.rawScore ?? c.tradePlan.qualityScore),
      }).catch(async error=>{
        await adminRest("agent_opportunities?id=eq."+encodeURIComponent(String(item.id)),{method:"PATCH",body:JSON.stringify({status:"expired"})});
        throw error;
      });
    saved.push(item);
  }
  return saved;
}
