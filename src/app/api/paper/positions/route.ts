import { executableQuote } from "@/lib/market-data/executable-quote";
import { protectiveExit } from "@/lib/paper/protective-exit";
import { paperStore } from "@/lib/paper/paper-store";
import { quoteStore } from "@/lib/market/quote-store";
import { emitUserNotification } from "@/lib/notifications/notification-events";
import { fail,ok } from "@/lib/security/api-response";

export async function GET() {
  const positions = await paperStore.listPositions();
  const marks:{id:string;instrumentId:string;price:number;observedAt:string;expectedUpdatedAt:string}[]=[];
  const ids=[...new Set(positions.filter(p=>p.quantity&&p.instrumentId&&p.updatedAt).map(p=>p.instrumentId!))];
  const snapshots=ids.length?await quoteStore.list(ids).catch(()=>[]):[];
  const prices=new Map(snapshots.map(q=>[q.instrumentId.toUpperCase(),q]));
  for (const position of positions) {
    if (!position.quantity || !position.instrumentId || !position.updatedAt) continue;
    const quote = prices.get(position.instrumentId.toUpperCase());
    if (!executableQuote(quote,position.instrumentId)) continue;
    const markPrice=quote.price*(position.paperRate??1);
    const protection=protectiveExit(position,{...quote,price:markPrice});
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
        continue;
      } catch { continue; }
    }
    marks.push({id:position.id,instrumentId:position.instrumentId,price:markPrice,observedAt:quote.timestamp,expectedUpdatedAt:position.updatedAt});
  }
  try{await paperStore.markPositions(marks);return ok(await paperStore.listPositions());}
  catch{return fail("POSITIONS_UNAVAILABLE","Unable to refresh positions. Try again.",503);}
}
