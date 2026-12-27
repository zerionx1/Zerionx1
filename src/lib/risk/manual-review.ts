import { executionPolicy } from "../../config/execution";
import { tradeGeometry, type TradeSide } from "./trade-geometry";

export function freshReview(id:unknown, reviewed:unknown, now=Date.now()){
 return typeof id==="string" && /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(id)
   && typeof reviewed==="number" && Number.isSafeInteger(reviewed)
   && reviewed<=now && now-reviewed<=executionPolicy.confirmationTtlSeconds*1000;
}
export function manualLevels(plan:{entry:number;side:TradeSide;quantity:number;stopLoss?:number|null;takeProfit?:number|null},price:number,minRatio:number){
 if(!(plan.quantity>0&&Number.isFinite(plan.quantity*price)&&price>0&&plan.entry>0&&Math.abs(price/plan.entry-1)<=0.005)) return "Price changed. Review the latest quote and quantity.";
 const g=tradeGeometry(plan.side,price,plan.stopLoss??0,plan.takeProfit??0);
 if(!g.valid)return "Enter a valid stop and target for this real order.";
 if(!(g.riskReward>=minRatio))return "Below your saved minimum reward. Adjust the target or your risk limits.";
 return null;
}
export function matchesExit(rows:Record<string,unknown>[],token:string,product:string,quantity:number){
 const found=rows.filter(p=>p.instrument_token===token&&p.product===product);
 return Number.isSafeInteger(quantity)&&quantity!==0&&found.length===1&&Number(found[0]?.quantity)===quantity;
}
