import { tradeGeometry } from "@/lib/risk/trade-geometry";
import { passesHistoryFilter } from "./high-probability";
export function eligible(row: Record<string, unknown>, strict = false) {
  const plan = (row.analysis as { tradePlan?: Record<string, unknown> } | null)
    ?.tradePlan;
  if (
    !plan ||
    !(
      Number(row.confidence) >= 70 &&
      Number(plan.qualityScore) >= 74 &&
      Number(plan.riskReward) >= 3
    )
  )
    return false;
  if (plan.side !== "buy" && plan.side !== "sell") return false;
  const shape = tradeGeometry(
    plan.side,
    Number(plan.entry),
    Number(plan.stopLoss),
    Number(Array.isArray(plan.targets) ? plan.targets[0] : 0),
  );
  return (
    shape.valid &&
    shape.riskReward + 1e-9 >= 3 &&
    (!strict || passesHistoryFilter(row.analysis))
  );
}
