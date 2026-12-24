import "server-only";
import { ForexResearchClient } from "@/lib/market-data/providers/biquote/research-client";
import { usdInrRates } from "./ledger";
import type { PaperDisplayRate } from "./display-money";
export async function readPaperUsdInr():Promise<PaperDisplayRate|null>{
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
