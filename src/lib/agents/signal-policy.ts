import {tradeGeometry} from "@/lib/risk/trade-geometry";
import type { ZerionScanResult } from "./types";

type Candidate = ZerionScanResult["candidates"][number];

export const QUALIFIED_MIN_CONFIDENCE = 70;
export const QUALIFIED_MIN_QUALITY = 74;
export const SUGGESTED_MIN_RISK_REWARD = 3;

export function qualifiesForPublication(candidate: Candidate) {
  const plan = candidate.tradePlan;
  if(plan.side!=="buy"&&plan.side!=="sell")return false;
  const levels=tradeGeometry(plan.side,Number(plan.entry),Number(plan.stopLoss),Number(plan.targets[0]));
  return (
    levels.valid && levels.riskReward+1e-9>=3 &&
    candidate.direction !== "neutral" &&
    candidate.confidence >= QUALIFIED_MIN_CONFIDENCE &&
    plan.qualityScore >= QUALIFIED_MIN_QUALITY &&
    Boolean(plan.entry) &&
    Boolean(plan.stopLoss) &&
    plan.targets.length >= 1 &&
    Number(plan.riskReward) >= SUGGESTED_MIN_RISK_REWARD
  );
}

export function boundedSignalValidityMinutes(value: unknown) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes)) return 15;
  return Math.max(3, Math.min(180, Math.round(minutes)));
}
