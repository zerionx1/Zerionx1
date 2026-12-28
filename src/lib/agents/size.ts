import {paperTradingPolicy as policy} from "@/config/paper-trading";
export function paperSize(entry:number,stop:number,rate:number,equity:number,available:number,pct:number,cap:number|null,step:number){
 const distance=Math.abs(entry-stop);
 if(![entry,stop,distance,rate,equity,available,pct,step].every(v=>Number.isFinite(v)&&v>0)||pct>100)return null;
 const budget=Math.min(equity*pct/100,cap??Infinity);
 const perUnit=rate*(distance+(entry+stop)*(policy.slippageBasisPoints+policy.commissionBasisPoints)/10000);
 const cash=Math.min(available,equity*policy.maxOrderNotionalPercent/100);
 const units=Math.min(budget/perUnit,cash/(entry*rate*1.001));
 const quantity=Number((Math.floor(units/step)*step).toFixed(8));
 if(!(quantity>0&&Number.isFinite(quantity)&&quantity*perUnit<=budget+1e-8))return null;
 return {quantity,riskInr:Number((distance*rate*quantity).toFixed(2))};
}
