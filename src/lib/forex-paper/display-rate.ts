import "server-only";
import { ForexResearchClient } from "@/lib/market-data/providers/biquote/research-client";
import { usdInrRates } from "./ledger";
export async function readPaperUsdInr():Promise<{rate:number;observedAt:string}|null>{
  if(process.env.BIQUOTE_DISPLAY_ENABLED!=="true")return null;
  const client=new ForexResearchClient();
  for(const symbol of ["USDINR","INRUSD"]){
    try{
      const q=await client.quote(symbol);
      if(typeof q.bid!=="number"||typeof q.ask!=="number")continue;
      const rates=usdInrRates({symbol,bid:q.bid,ask:q.ask,eventTime:q.eventTime,quality:q.quality,executable:false},Date.now());
      const rate=(rates.bid+rates.ask)/2;
      if(Number.isFinite(rate)&&rate>0)return {rate,observedAt:new Date(q.eventTime).toISOString()};
    }catch{}
  }
  return null;
}
