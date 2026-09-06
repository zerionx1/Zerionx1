import { currentUser, insert, select, update } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";
import { executeApprovedOpportunity, RiskConfirmationRequiredError } from "@/lib/execution/opportunity-executor";
import { emitUserNotification } from "@/lib/notifications/notification-events";
import { tradeGeometry } from "@/lib/risk/trade-geometry";

function record(v: unknown) { return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}; }
function brokerFor(m: string) { return m === "crypto" ? "coindcx" : m === "forex" ? "exness-mt5" : "upstox"; }

export async function POST(request: Request, context: { params: Promise<{ opportunityId: string }> }) {
  try {
    const user=await currentUser(), {opportunityId}=await context.params;
    const body=await request.json().catch(()=>null) as {confirmed?:boolean;mode?:"paper"|"live";quantity?:number;stopLoss?:number;takeProfit?:number;autoTrailing?:boolean;riskOverrideConfirmed?:boolean}|null;
    if(body?.confirmed!==true||!body.mode)return fail("CONFIRMATION_REQUIRED","Explicit Paper or Real confirmation is required",400);
    const quantity=Number(body.quantity);if(!Number.isFinite(quantity)||quantity<=0)return fail("INVALID_QUANTITY","Quantity must be greater than zero",400);
    const opportunity=(await select("agent_opportunities",`id=eq.${encodeURIComponent(opportunityId)}&status=eq.active&limit=1`))[0];
    if(!opportunity)return fail("OPPORTUNITY_NOT_FOUND","Opportunity not found or no longer active",404);
    const expiresAt=Date.parse(String(opportunity.expires_at??""));if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())return fail("OPPORTUNITY_EXPIRED","This setup is no longer current.",410);
    const analysis=record(opportunity.analysis), plan=record(analysis.tradePlan), targets=Array.isArray(plan.targets)?plan.targets:[];
    const side=String(plan.side??"").toLowerCase(), entry=Number(plan.entry), defaultStopLoss=Number(plan.stopLoss), defaultTakeProfit=Number(targets[0]);
    const stopLoss=Number.isFinite(Number(body.stopLoss))?Number(body.stopLoss):defaultStopLoss, takeProfit=Number.isFinite(Number(body.takeProfit))?Number(body.takeProfit):defaultTakeProfit;
    const suggestedRiskReward=Number(plan.riskReward), qualityScore=Number(plan.qualityScore??0);
    // Qualification stays strict: Zerion only publishes its own setup when the
    // suggested structure is >=1:3. User edits after approval are their choice.
    if(Number(opportunity.confidence)<70||qualityScore<74||suggestedRiskReward<3||!["buy","sell"].includes(side)||!Number.isFinite(entry)||!Number.isFinite(stopLoss)||!Number.isFinite(takeProfit))return fail("SETUP_NOT_QUALIFIED","Trade no longer meets Zerion suggestion-quality gates",422);
    const geometry=tradeGeometry(side as "buy"|"sell",entry,stopLoss,takeProfit);if(!geometry.valid)return fail("INVALID_RISK_GEOMETRY","Stop loss and target must remain on the correct side of entry",422);
    const riskReward=geometry.riskReward, market=String(opportunity.market??"india"), broker=body.mode==="paper"?"paper":brokerFor(market), now=new Date().toISOString();
    const orderPayload={opportunityId,symbol:String(opportunity.symbol),market,side,quantity,entry,stopLoss,takeProfit,riskReward,suggestedRiskReward,qualityScore,support:plan.support??null,resistance:plan.resistance??null,instrumentId:plan.instrumentId??null,executionSymbol:plan.executionSymbol??null,trailing:plan.trailing??null,autoTrailing:body.autoTrailing===true,riskOverrideConfirmed:body.riskOverrideConfirmed===true,trailingLastStop:stopLoss};
    const proposals=await insert<Record<string,unknown>>("trade_proposals",{owner_id:user.id,broker_key:broker,strategy_id:null,mode:body.mode,status:"executing",symbol:opportunity.symbol,order_payload:orderPayload,rationale:[String(opportunity.reason)],confidence:opportunity.confidence,confirmed_at:now,expires_at:opportunity.expires_at,created_at:now,updated_at:now}),proposal=proposals[0];
    if(!proposal?.id)return fail("PROPOSAL_CREATE_FAILED","Unable to create approved trade record",500);
    try{
      const execution=await executeApprovedOpportunity(body.mode,{opportunityId,symbol:String(opportunity.symbol),market,side:side as "buy"|"sell",quantity,entry,stopLoss,takeProfit,riskReward,support:Number.isFinite(Number(plan.support))?Number(plan.support):null,resistance:Number.isFinite(Number(plan.resistance))?Number(plan.resistance):null,instrumentId:plan.instrumentId?String(plan.instrumentId):null,executionSymbol:plan.executionSymbol?String(plan.executionSymbol):null,autoTrailing:body.autoTrailing===true,riskOverrideConfirmed:body.riskOverrideConfirmed===true,trailing:(()=>{const t=record(plan.trailing);return{enabled:Boolean(t.enabled),trigger:Number.isFinite(Number(t.trigger))?Number(t.trigger):null,distance:Number.isFinite(Number(t.distance))?Number(t.distance):null}})()});
      await update("trade_proposals",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`,{status:"executed",execution_result:execution,order_payload:{...orderPayload,execution},updated_at:new Date().toISOString()});
      await emitUserNotification({kind:body.mode==="paper"?"paper-order-filled":"live-order-update",title:`${String(opportunity.symbol)} order accepted`,body:`${body.mode==="paper"?"Paper":"Real"} ${side.toUpperCase()} · quantity ${quantity} · selected R:R 1:${riskReward.toFixed(2)}`,priority:"normal",eventKey:`execution:${proposal.id}:accepted`,actionUrl:body.mode==="paper"?"/dashboard/paper/positions":"/dashboard/positions",data:{proposalId:proposal.id,opportunityId,symbol:opportunity.symbol,side,quantity,mode:body.mode,riskReward,status:"accepted"}}).catch(()=>{});
      return ok({proposal:{...proposal,status:"executed"},executionStarted:true,execution,nextAction:{url:body.mode==="paper"?"/dashboard/paper/positions":"/dashboard/positions",mode:body.mode,broker},message:`${body.mode==="paper"?"Paper":"Real"} trade executed with quantity ${quantity}.`},201)
    }catch(executionError){
      if(executionError instanceof RiskConfirmationRequiredError){await update("trade_proposals",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`,{status:"awaiting-risk-confirmation",execution_result:{ok:false,code:executionError.code,...executionError.details},updated_at:new Date().toISOString()}).catch(()=>{});return fail(executionError.code,executionError.message,409,executionError.details)}
      const message=executionError instanceof Error?executionError.message:"Trade execution failed";await update("trade_proposals",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`,{status:"execution-failed",execution_result:{ok:false,error:message},updated_at:new Date().toISOString()}).catch(()=>{});await emitUserNotification({kind:body.mode==="paper"?"paper-order-rejected":"live-order-update",title:`${String(opportunity.symbol)} order rejected`,body:message,priority:"high",eventKey:`execution:${proposal.id}:rejected`,actionUrl:"/dashboard/notifications",data:{proposalId:proposal.id,symbol:opportunity.symbol,quantity,mode:body.mode,status:"rejected"}}).catch(()=>{});return fail("APPROVED_TRADE_EXECUTION_FAILED",message,502)
    }
  }catch(error){return fail("OPPORTUNITY_APPROVAL_FAILED",error instanceof Error?error.message:"Unable to approve opportunity",400)}
}
