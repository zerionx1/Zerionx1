import {symbolKey} from "@/config/core-symbols";
type Snapshot={symbol:string;direction:string;confidence:number;price:number};
export function reversals(active:Record<string,unknown>[],quotes:Snapshot[]){
 return active.flatMap(row=>{
  const q=quotes.find(x=>symbolKey(x.symbol)===symbolKey(row.symbol));
  const plan=(row.analysis as {tradePlan?:{entry?:number;stopLoss?:number}})?.tradePlan;
  const entry=Number(plan?.entry),stop=Number(plan?.stopLoss);
  if(!q||!(entry>0&&stop>0&&q.price>0)||entry===stop)return [];
  const adverse=(q.price-entry)/(stop-entry);
  const opposite=q.confidence>=70&&q.direction!=="neutral"&&q.direction!==row.direction;
  if(!opposite&&adverse<0.7)return [];
  return [{id:String(row.id),symbol:q.symbol,price:q.price,stop}];
 });
}
