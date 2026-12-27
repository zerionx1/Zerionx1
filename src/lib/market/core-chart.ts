import {symbolKey,coreSymbols} from "@/config/core-symbols";
import type {MarketInstrument} from "@/types/market";

export function chartSearch(symbol:string){
 const index=coreSymbols.findIndex(s=>symbolKey(s)===symbolKey(symbol));
 const params=new URLSearchParams({q:symbol});
 if(index>=0)params.set("workspace",index<2?"india":index<4?"forex":"crypto");
 return "/api/markets/search?"+params;
}
// Keep the exact MT5 name for orders. Only auto-select an unambiguous suffix.
export function matchMt5<T extends {symbol:string}>(rows:T[],symbol:string){
 const wanted=symbolKey(symbol);
 const exact=rows.find(x=>x.symbol.toUpperCase()===wanted);
 if(exact||!["XAUUSD","EURUSD"].includes(wanted))return exact;
 const matches=rows.filter(x=>new RegExp("^"+wanted+"(?:m|c|a|r|z|[.](?:pro|raw|m))$","i").test(x.symbol));
 return matches.length===1?matches[0]:undefined;
}
export function chartMatch(rows:MarketInstrument[],symbol:string,id=""){
 const valid=rows.filter(x=>/^(upstox|coindcx|coindcx-futures|forex):/i.test(x.id)&&x.providerAvailability!=="unavailable");
 if(id)return valid.find(x=>x.id===id);
 const key=symbolKey(symbol);
 if(key==="EURUSD"||key==="XAUUSD")return matchMt5(valid.filter(x=>x.market==="forex"),key);
 return valid.find(x=>symbolKey(x.symbol)===key&&
  (!(key==="NIFTY50"||key==="BANKNIFTY")||x.market==="indian-index")&&
  (!(key==="BTCUSDT"||key==="ETHUSDT")||x.id.startsWith("coindcx:")));
}
