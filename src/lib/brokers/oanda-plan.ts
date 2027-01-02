import { z } from "zod";
import { symbol } from "@/lib/market-data/providers/oanda/adapter";
const amount = z.coerce.number().finite().positive();
export const setup = z
  .object({
    instrument: symbol,
    side: z.enum(["BUY", "SELL"]),
    start: amount.int(),
    end: amount.int(),
    maxTrades: amount.int().safe(),
    units: amount.int().safe(),
    entry: amount,
    stop: amount,
    target: amount,
    capital: amount,
    risk: amount,
  })
  .refine(
    (p) =>
      p.start < p.end &&
      (p.side === "BUY"
        ? p.stop < p.entry && p.entry < p.target
        : p.target < p.entry && p.entry < p.stop),
  );
export type Plan = z.infer<typeof setup> & {
  count: number;
  armed: boolean;
  result: string;
};
type Info = {
  name: string;
  minimumTradeSize: number;
  maximumOrderUnits: number;
  displayPrecision: number;
};
export function permitted(p: z.infer<typeof setup>, i: Info, currency: string) {
  return (
    i.name === p.instrument &&
    i.name.endsWith("_" + currency) &&
    p.units >= i.minimumTradeSize &&
    p.units <= i.maximumOrderUnits &&
    p.entry * p.units <= p.capital &&
    Math.abs(p.entry - p.stop) * p.units * p.maxTrades <= p.risk + 1e-9 &&
    p.risk <= p.capital &&
    [p.entry, p.stop, p.target].every(
      (n) => Number(n.toFixed(i.displayPrecision)) === n,
    )
  );
}
export function decide(
  p: Plan,
  q: { time: string; tradeable: boolean; bid: number; ask: number },
  now: number,
  precision: number,
) {
  const age = now - Date.parse(q.time);
  if (
    !q.tradeable ||
    !(age >= -1000 && age < 10000) ||
    now < p.start ||
    now >= p.end ||
    p.count >= p.maxTrades
  )
    return;
  const buy = p.side === "BUY";
  if (buy ? q.ask > p.entry : q.bid < p.entry)
    return p.armed ? undefined : "arm";
  if (!p.armed || (buy ? q.bid <= p.stop : q.ask >= p.stop)) return;
  return {
    type: "MARKET",
    instrument: p.instrument,
    units: String(buy ? p.units : -p.units),
    timeInForce: "FOK",
    positionFill: "DEFAULT",
    priceBound: p.entry.toFixed(precision),
    stopLossOnFill: { price: p.stop.toFixed(precision) },
    takeProfitOnFill: { price: p.target.toFixed(precision) },
  };
}
