import { paperStore } from "@/lib/paper/paper-store";
import { quoteStore } from "@/lib/market/quote-store";
import { emitUserNotification } from "@/lib/notifications/notification-events";
import { ok } from "@/lib/security/api-response";

export async function GET() {
  const positions = await paperStore.listPositions();
  const marked = [];
  for (const position of positions) {
    if (!position.quantity) { marked.push(position); continue; }
    const quote = (position.instrumentId ? await quoteStore.get(position.instrumentId).catch(() => null) : null)
      ?? await quoteStore.get(position.symbol).catch(() => null);
    if (!quote) { marked.push(position); continue; }
    const markPrice = quote.price, long = position.quantity > 0;
    const stopHit = position.stopLoss != null && (long ? markPrice <= position.stopLoss : markPrice >= position.stopLoss);
    const targetHit = position.targetPrice != null && (long ? markPrice >= position.targetPrice : markPrice <= position.targetPrice);
    if (stopHit || targetHit) {
      const exitPrice = stopHit ? Number(position.stopLoss) : Number(position.targetPrice);
      try {
        const closed = await paperStore.closePosition(position.id, exitPrice);
        await emitUserNotification({
          kind: stopHit ? "stop-loss-triggered" : "target-reached",
          title: `${position.symbol} paper ${stopHit ? "stop loss" : "target"} reached`,
          body: `Paper position closed @ ${exitPrice} · P&L ${Number(closed.realizedDelta).toFixed(2)}`,
          priority: stopHit ? "high" : "normal", eventKey: `paper-auto-close:${position.id}:${stopHit ? "sl" : "tp"}`,
          actionUrl: "/dashboard/positions",
          data: { positionId: position.id, symbol: position.symbol, exitPrice, realizedPnl: closed.realizedDelta, reason: stopHit ? "stop-loss" : "target" },
        }).catch(() => {});
        marked.push(closed); continue;
      } catch {}
    }
    marked.push({ ...position, markPrice, unrealizedPnl: (markPrice - position.averagePrice) * position.quantity });
  }
  await paperStore.markPositions(marked.filter((p) => p.quantity !== 0)).catch(() => {});
  return ok(marked);
}
