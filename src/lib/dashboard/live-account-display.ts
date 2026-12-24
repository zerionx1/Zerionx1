import { isRealMt5Account, reportedNumber } from "./position-display";

type Row = Record<string, unknown>;
export type DisplayBroker = "upstox" | "coindcx" | "exness-mt5";
export type AccountMetric = { label: string; value: string };
export function object(value: unknown): Row | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : null;
}
function list(value: unknown): Row[] | null {
  const candidate = Array.isArray(value) ? value : object(value)?.data ?? object(value)?.positions;
  return Array.isArray(candidate) && candidate.every(item => object(item)) ? candidate as Row[] : null;
}
function amount(value: unknown, currency: string): string {
  const number = reportedNumber(value);
  return number === null || !currency ? "Unavailable" : currency + " " + number.toLocaleString();
}
function count(value: Row[] | null) { return value === null ? "Unavailable" : String(value.length); }
function countOpen(value: Row[] | null, field: (row: Row) => unknown) {
  if (!value) return "Unavailable";
  const quantities = value.map(row => reportedNumber(field(row)));
  return quantities.some(quantity => quantity === null) ? "Unavailable" : String(quantities.filter(quantity => quantity !== 0).length);
}
export function liveAccountMetrics(broker: DisplayBroker, payload: unknown): { metrics: AccountMetric[]; message?: string } {
  const data = object(payload);
  if (!data || data.broker !== broker) return { metrics: [], message: "Broker response could not be verified." };
  if (broker === "exness-mt5") {
    if (!isRealMt5Account(data.environment)) return { metrics: [], message: "MT5 demo or unknown environment. It is not a real-money account." };
    const account = object(data.account);
    const currency = typeof account?.currency === "string" ? account.currency : "";
    return { metrics: [
      { label: "Balance", value: amount(account?.balance, currency) },
      { label: "Equity", value: amount(account?.equity, currency) },
      { label: "Free margin", value: amount(account?.margin_free, currency) },
      { label: "Open positions", value: count(list(data.positions)) },
    ] };
  }
  if (broker === "upstox") {
    const funds = object(object(data.funds)?.data);
    const equity = object(funds?.equity);
    const positions = list(data.positions);
    return { metrics: [
      { label: "Equity available margin", value: amount(equity?.available_margin ?? funds?.available_margin, "INR") },
      { label: "Open positions", value: countOpen(positions, row => row.quantity ?? row.net_quantity) },
      { label: "Holdings", value: count(list(data.holdings)) },
      { label: "Orders today", value: count(list(data.orders)) },
    ] };
  }
  const balances = list(data.balances);
  const funded = balances?.filter(row => {
    const available = reportedNumber(row.balance ?? row.available_balance);
    const locked = reportedNumber(row.locked_balance);
    return available !== null && available > 0 || locked !== null && locked > 0;
  });
  return { metrics: [
    { label: "Funded assets", value: count(funded ?? null) },
    { label: "Futures positions", value: countOpen(list(data.futuresPositions), row => row.active_pos ?? row.quantity ?? row.position_size) },
    ...(funded ?? []).slice(0, 30).map(row => ({
      label: String(row.currency ?? row.symbol ?? "Asset") + " available",
      value: amount(row.balance ?? row.available_balance, String(row.currency ?? row.symbol ?? "")),
    })),
  ] };
}
