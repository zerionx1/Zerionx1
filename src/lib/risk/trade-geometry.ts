export type TradeSide = "buy" | "sell";

export function tradeGeometry(side: TradeSide, entry: number, stopLoss: number, takeProfit: number) {
  const finite = [entry, stopLoss, takeProfit].every((value) => Number.isFinite(value) && value > 0);
  if (!finite) return { valid: false, risk: 0, reward: 0, riskReward: 0 };
  const valid = side === "buy" ? stopLoss < entry && takeProfit > entry : stopLoss > entry && takeProfit < entry;
  const risk = Math.abs(entry - stopLoss);
  const reward = Math.abs(takeProfit - entry);
  return { valid: valid && risk > 0 && reward > 0, risk, reward, riskReward: risk > 0 ? reward / risk : 0 };
}
