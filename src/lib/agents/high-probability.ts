// Setup scores cannot substitute for observed, calibrated outcomes.
export function passesHistoryFilter(analysis: unknown) {
  const plan = (analysis as { tradePlan?: Record<string, unknown> } | null)
    ?.tradePlan;
  return (
    plan?.probabilityState === "calibrated" &&
    Number(plan.probabilitySample) >= 40 &&
    typeof plan.probability === "number" &&
    plan.probability >= 90 &&
    plan.probability <= 100
  );
}
