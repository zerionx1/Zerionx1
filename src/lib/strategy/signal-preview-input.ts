import type { Candle,Timeframe } from "@/types/market";
import { normalizeProviderCandles } from "@/lib/market-data/provider-candle-integrity";
const frames:Partial<Record<Timeframe,number>>={"1m":60000,"5m":300000,"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000};
export function previewPair(market:string,symbol:string){
 if(market!=="crypto")return null;
 const v=symbol.trim().toUpperCase().replace(/^COINDCX:/,"");
 const pairs:Record<string,string>={"BTC/USDT":"B-BTC_USDT","ETH/USDT":"B-ETH_USDT","XRP/USDT":"B-XRP_USDT","SOL/USDT":"B-SOL_USDT"};
 return pairs[v]??(Object.values(pairs).includes(v)?v:null);
}
export function completedPreviewCandles(rows:Candle[],timeframe:Timeframe,now=Date.now()){
 const ms=frames[timeframe];if(!ms)return [];
 const done=normalizeProviderCandles(rows).filter(c=>Date.parse(c.time)+ms<=now);
 if(done.length<60)return [];
 const recent=done.slice(-60),last=Date.parse(recent[59]!.time);
 if(now-last-ms>2*ms)return [];
 for(let i=1;i<recent.length;i++)if(Date.parse(recent[i]!.time)-Date.parse(recent[i-1]!.time)!==ms)return [];
 return done;
}
