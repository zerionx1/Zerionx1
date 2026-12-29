// Setup scores cannot substitute for observed, calibrated outcomes.
export function verifiedSetup(analysis: unknown) {
  const p = (analysis as { tradePlan?: Record<string, unknown> } | null)
    ?.tradePlan;
  return (
    passesHistoryFilter(analysis) &&
    String(p?.setupKey).startsWith("retest-v2-") &&
    Number(p?.probabilityLow) >= 80
  );
}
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
