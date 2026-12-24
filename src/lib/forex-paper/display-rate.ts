import "server-only";
import { ForexResearchClient } from "@/lib/market-data/providers/biquote/research-client";
import { usdInrRates } from "./ledger";
import type { PaperDisplayRate } from "./display-money";
async function intraday():Promise<PaperDisplayRate|null>{
  if(process.env.BIQUOTE_DISPLAY_ENABLED!=="true")return null;
  const deadline=AbortSignal.timeout(2000);
  const client=new ForexResearchClient((input,init)=>fetch(input,{...init,signal:init?.signal?AbortSignal.any([deadline,init.signal]):deadline}));
  const candidates=await Promise.all(["USDINR","INRUSD"].map(async symbol=>{
    try{
      const q=await client.quote(symbol);
      if(typeof q.bid!=="number"||typeof q.ask!=="number")return null;
      const rates=usdInrRates({symbol,bid:q.bid,ask:q.ask,eventTime:q.eventTime,quality:q.quality,executable:false},Date.now());
      const rate=(rates.bid+rates.ask)/2;
      return Number.isFinite(rate)&&rate>0?{rate,observedAt:new Date(q.eventTime).toISOString()}:null;
    }catch{return null;}
  }));
  return candidates[0]??candidates[1]??null;
}

// Informational equivalent only. The trading ledger never consumes this rate.
export async function readPaperUsdInr():Promise<PaperDisplayRate|null>{
 const current=await intraday();
 if(current)return current;
 try{
  const r=await fetch("https://api.frankfurter.dev/v2/rate/USD/INR",{next:{revalidate:1800},signal:AbortSignal.timeout(1600)});
  if(!r.ok)return null;
  const q=await r.json();
  if(q.base!=="USD"||q.quote!=="INR"||!Number.isFinite(q.rate)||q.rate<=0||!/^\d{4}-\d{2}-\d{2}$/.test(q.date))return null;
  const age=Date.now()-Date.parse(q.date);
  if(!Number.isFinite(age)||age<0||age>4*86400000)return null;
  return {observedAt:new Date(q.date).toISOString(),rate:q.rate,reference:"Frankfurter"};
 }catch{return null}
}
