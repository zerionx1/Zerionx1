import { executableQuote } from "@/lib/market-data/executable-quote";
import { protectiveExit } from "@/lib/paper/protective-exit";
import { paperStore } from "@/lib/paper/paper-store";
import { quoteStore } from "@/lib/market/quote-store";
import { emitUserNotification } from "@/lib/notifications/notification-events";
import { ok } from "@/lib/security/api-response";

export async function GET() {
  const positions = await paperStore.listPositions();
  const marked = [];
  for (const position of positions) {
    if (!position.quantity) { marked.push(position); continue; }
    const quote = await quoteStore.get(position.instrumentId??position.symbol).catch(()=>null);
    if (!executableQuote(quote,position.instrumentId)) { marked.push(position); continue; }
    const markPrice=quote.price;
    const protection=protectiveExit(position,quote);
    if(protection){
      const stopHit=protection.reason==="stop-loss",exitPrice=protection.price;
      try {
        const closed = await paperStore.closePosition(position.id, exitPrice, protection.reason);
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
