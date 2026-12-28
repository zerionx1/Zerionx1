import "server-only";
import {paperSize} from "./size";
import {paperStore} from "@/lib/paper/paper-store";
import {getRiskControls} from "@/lib/risk/trading-risk-controls";
import {quoteStore} from "@/lib/market/quote-store";
import {executableQuote} from "@/lib/market-data/executable-quote";

type Row=Record<string,unknown>;
export async function sizes(rows:Row[]){
 const out=new Map<string,ReturnType<typeof paperSize>>();
 if(!rows.length)return out;
 const plans=rows.map(r=>({id:String(r.id),plan:(r.analysis as {tradePlan?:Row})?.tradePlan}));
 const [a,c]=await Promise.all([paperStore.getAccount(),getRiskControls("paper")]);
 if(a.currency!=="INR")return out;
 const rates=new Map<string,number>();
 await Promise.all(["forex:USDINR","coindcx:B-USDT_INR"].map(async key=>{
  if(!plans.some(({plan})=>String(plan?.instrumentId).startsWith(key.split(":")[0]+":")))return;
  const q=await quoteStore.get(key).catch(()=>null);
  if(executableQuote(q,key))rates.set(key,q.price);
 }));
 for(const {id,plan} of plans){
  if(!plan)continue;
  const key=String(plan.instrumentId);
  const rate=key.startsWith("upstox:NSE_INDEX|")?1:key.startsWith("forex:XAUUSD")?rates.get("forex:USDINR"):key.startsWith("coindcx:")&&key.endsWith("_USDT")?rates.get("coindcx:B-USDT_INR"):null;
  if(!rate)continue;
  out.set(id,paperSize(Number(plan.entry),Number(plan.stopLoss),rate,a.equity,Math.min(a.buyingPower,c.maxTotalExposure??Infinity),c.riskPerTradePct,c.maxLossPerTrade,key.startsWith("upstox:")?1:0.000001));
 }
 return out;
}
