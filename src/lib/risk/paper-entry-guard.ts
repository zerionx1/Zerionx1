import type { MarketQuote } from "@/types/market";
import type {
  PaperAccount,
  PaperOrder,
  PaperPosition,
} from "@/types/paper-trading";
import type { TradingRiskControls } from "@/types/risk-controls";
import { executableQuote } from "@/lib/market-data/executable-quote";

export function paperEntryGuard(input: {
  manualChart?: boolean;
  paperRate?: number;
  account: PaperAccount;
  positions: PaperPosition[];
  orders: PaperOrder[];
  quote: MarketQuote;
  controls: TradingRiskControls;
  side: "buy" | "sell";
  quantity: number;
  stopLoss?: number;
  target?: number;
}): string | null {
  const {
    account,
    positions,
    orders,
    quote,
    controls,
    side,
    quantity,
    stopLoss,
    target,
  } = input;
  if (!executableQuote(quote))
    return "A recent market price is required. Try again when prices are available.";
  // This ledger books fills in the account currency. A display rate is not a fill rate.
  const instrument = quote.instrumentId ?? "";
  const currency = /^forex:/i.test(instrument)
    ? instrument.slice(9, 12).toUpperCase()
    : /^coindcx(?:-futures)?:/i.test(instrument)
      ? instrument.split("_").at(-1)?.toUpperCase()
      : /^upstox:/i.test(instrument)
        ? "INR"
        : null;
  const converted =
    (currency === "USDT" || (/^forex:/i.test(instrument)&&/^[A-Z]{3}$/.test(currency??"")&&input.paperRate!==1)) &&
    account.currency === "INR" &&
    input.manualChart &&
    Number.isFinite(input.paperRate) &&
    Number(input.paperRate) > 0;
  if (
    !converted &&
    currency &&
    account.currency &&
    currency !== account.currency
  )
    return "Choose a market quoted in your paper account currency. Cross-currency fills are unavailable.";
  if (!Number.isFinite(quantity) || quantity <= 0)
    return "Enter a valid quantity.";
  if (!Number.isFinite(account.equity) || account.equity <= 0)
    return "Your paper balance is insufficient.";
  if (
    stopLoss !== undefined &&
    (!Number.isFinite(stopLoss) ||
      stopLoss <= 0 ||
      (side === "buy" ? stopLoss >= quote.price : stopLoss <= quote.price))
  )
    return "Stop loss must be on the correct side of the current price.";
  if (
    target !== undefined &&
    (!Number.isFinite(target) ||
      target <= 0 ||
      (side === "buy" ? target <= quote.price : target >= quote.price))
  )
    return "Target must be on the correct side of the current price.";
  const open = positions.filter((p) => p.quantity !== 0),
    exposure = open.reduce((s, p) => s + Math.abs(p.quantity * p.markPrice), 0),
    today = new Date().toISOString().slice(0, 10);
  if (!Number.isFinite(exposure) || !Number.isFinite(account.dailyPnl))
    return "Unable to verify account risk.";
  if (
    controls.stopAfterDailyLoss &&
    controls.dailyMaxLoss !== null &&
    account.dailyPnl <= -controls.dailyMaxLoss
  )
    return "Your daily loss limit has been reached.";
  if (
    controls.stopAfterDailyTarget &&
    controls.dailyProfitTarget !== null &&
    account.dailyPnl >= controls.dailyProfitTarget
  )
    return "Your daily profit target has been reached.";
  if (open.length >= controls.maxOpenPositions)
    return "Your open-position limit has been reached.";
  if (
    orders.filter(
      (o) =>
        o.createdAt.startsWith(today) &&
        ["filled", "partially-filled", "pending"].includes(o.status),
    ).length >= controls.maxTradesPerDay
  )
    return "Your daily trade limit has been reached.";
  if (
    controls.maxTotalExposure !== null &&
    exposure + quantity * quote.price > controls.maxTotalExposure
  )
    return "This order exceeds your exposure limit.";
  if (stopLoss === undefined)
    return input.manualChart
      ? null
      : "Set a stop loss before placing a new order.";
  const loss = Math.abs(quote.price - stopLoss) * quantity;
  const budget = Math.min(
    (account.equity * controls.riskPerTradePct) / 100,
    controls.maxLossPerTrade ?? Infinity,
  );
  if (!Number.isFinite(budget) || budget <= 0 || loss > budget)
    return "This order exceeds your maximum risk. Reduce quantity or review your stop loss.";
  if (
    target !== undefined &&
    Math.abs(target - quote.price) / Math.abs(quote.price - stopLoss) <
      controls.minRiskReward
  )
    return "This target does not meet your saved risk-to-reward limit.";
  return null;
}
