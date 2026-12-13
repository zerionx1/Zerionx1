import { paperRequestIdentity } from "@/lib/paper/request-identity";
import { executableQuote } from "@/lib/market-data/executable-quote";
import { paperEntryGuard } from "@/lib/risk/paper-entry-guard";
import { assertNewEntryAllowed } from "@/lib/risk/entry-safety";
import { paperOrderSchema } from "@/lib/validation/paper-order";
import { paperStore } from "@/lib/paper/paper-store";
import { quoteStore } from "@/lib/market/quote-store";
import { executePaperOrder } from "@/lib/paper/paper-engine";
import { createClientOrderId } from "@/lib/paper/order-id";
import { fail, ok } from "@/lib/security/api-response";
import type { PaperOrder } from "@/types/paper-trading";
import { enforceRiskControls, getRiskControls } from "@/lib/risk/trading-risk-controls";
import { emitUserNotification } from "@/lib/notifications/notification-events";

export async function GET(){return ok(await paperStore.listOrders())}
export async function POST(request:Request){
 const raw=await request.json().catch(()=>null) as (Record<string,unknown>|null),override=raw?.riskOverrideConfirmed===true;
 const parsed=paperOrderSchema.safeParse(raw);if(!parsed.success)return fail("VALIDATION_ERROR","Invalid paper order",400,parsed.error.flatten());
 let identity:ReturnType<typeof paperRequestIdentity>;
 try{identity=paperRequestIdentity(request.headers.get("Idempotency-Key"),parsed.data)}catch{return fail("INVALID_ORDER_REFERENCE","Invalid order reference. Refresh and try again.",400)}
 async function priorResponse(){
  if(!identity)return null;
  const order=await paperStore.getOrderByClientId(identity.clientOrderId);
  if(!order)return await paperStore.hasUsedOrderReference(identity.clientOrderId)?fail("ORDER_ALREADY_RECORDED","This reference was used previously. The original order is no longer in your history. Do not retry it.",409):null;
  if(order.requestFingerprint!==identity.fingerprint)return fail("ORDER_REFERENCE_CONFLICT","This order reference is already used for different details.",409);
  if(order.status==="filled")return ok({accepted:true,order,replayed:true});
  return fail("ORDER_ALREADY_RECORDED","This order has already been recorded. Review your order history.",409,order);
 }
 try{const prior=await priorResponse();if(prior)return prior}catch{return fail("ORDER_STATUS_UNCONFIRMED","Unable to verify order status. Refresh your order history.",503)}

 try{await assertNewEntryAllowed("paper")}catch(e){return fail("ENTRY_BLOCKED",e instanceof Error?e.message:"New entries are paused",423)}
 if(parsed.data.type!=="market")return fail("ORDER_TYPE_UNAVAILABLE","Only market orders are currently supported in paper trading.",422);
 const account=await paperStore.getAccount(),positions=await paperStore.listPositions(),orders=await paperStore.listOrders(),quote=await quoteStore.get(parsed.data.instrumentId??parsed.data.symbol);
 if(!executableQuote(quote,parsed.data.instrumentId))return fail("QUOTE_UNAVAILABLE",`No live quote configured for ${parsed.data.symbol}`,409);
 const controls=await getRiskControls("paper"),today=new Date().toISOString().slice(0,10),exposure=positions.reduce((s,p)=>s+Math.abs(p.quantity*p.markPrice),0),stopLoss=parsed.data.stopLoss??(controls.defaultStopLossPct?quote.price*(1+(parsed.data.side==="sell"?1:-1)*controls.defaultStopLossPct/100):undefined);
 const guard=paperEntryGuard({account,positions,orders,quote,controls,side:parsed.data.side,quantity:parsed.data.quantity,stopLoss,target:parsed.data.targetPrice});if(guard)return fail("RISK_LIMIT_BLOCKED",guard,422);
 const risk=enforceRiskControls(controls,{dailyPnl:account.dailyPnl,openPositions:positions.filter(p=>p.quantity!==0).length,totalExposure:exposure,tradesToday:orders.filter(o=>o.createdAt.startsWith(today)).length,proposedExposure:Number(parsed.data.quantity)*quote.price,proposedMaxLoss:stopLoss?Math.abs(quote.price-stopLoss)*Number(parsed.data.quantity):undefined});
 if(!risk.allowed){await emitUserNotification({kind:"paper-order-rejected",title:`${parsed.data.symbol} paper order blocked`,body:risk.reason??"Risk controls blocked the paper order",priority:"high",eventKey:`paper-risk-${crypto.randomUUID()}`,actionUrl:"/dashboard/risk"});return fail("RISK_LIMIT_BLOCKED",risk.reason??"Paper risk limit blocked order",422)}
 const now=new Date().toISOString(),order:PaperOrder={id:crypto.randomUUID(),accountId:account.id,...parsed.data,instrumentId:quote.instrumentId,symbol:quote.symbol,stopLoss,targetPrice:parsed.data.targetPrice??(controls.defaultTakeProfitPct?quote.price*(1+(parsed.data.side==="sell"?-1:1)*controls.defaultTakeProfitPct/100):undefined),filledQuantity:0,status:"pending",createdAt:now,updatedAt:now,clientOrderId:identity?.clientOrderId??createClientOrderId(),requestFingerprint:identity?.fingerprint};
 const result=executePaperOrder({account,quote,order,riskOverrideConfirmed:override});
 if(!result.accepted&&result.reason==="risk_confirmation_required")return fail("RISK_CONFIRMATION_REQUIRED",result.order.rejectionReason??"Explicit confirmation required",409,result.guard);
 try{if(result.accepted&&result.order.averageFillPrice)await paperStore.applyFill(result.order,result.order.averageFillPrice,result.fees,account);else await paperStore.addOrder(result.order);}catch{try{const prior=await priorResponse();if(prior)return prior}catch{}return fail("ORDER_STATUS_UNCONFIRMED","Unable to confirm the order. Review your order history before retrying.",409)}
 await emitUserNotification({kind:result.accepted?"paper-order-filled":"paper-order-rejected",title:`${parsed.data.symbol} paper order ${result.accepted?"filled":"rejected"}`,body:result.accepted?`${parsed.data.side.toUpperCase()} ${parsed.data.quantity} @ ${Number(result.order.averageFillPrice??quote.price).toLocaleString()}`:(result.reason??"Paper order rejected"),priority:result.accepted?"normal":"high",eventKey:`paper-order-${result.order.id}-${result.order.status}`,actionUrl:result.accepted?"/dashboard/paper/positions":"/dashboard/paper/history",data:{orderId:result.order.id,symbol:parsed.data.symbol,status:result.order.status}}).catch(()=>{});
 return result.accepted?ok(result,201):fail("ORDER_REJECTED",result.reason??"Paper order rejected",422,result.order);
}
