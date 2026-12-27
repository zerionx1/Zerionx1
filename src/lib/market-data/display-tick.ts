import {providerQuoteTime} from "./quote-time";

export type Tick={instrumentId:string;timestamp:string;price:number;delayed?:boolean};
export function usableTick(q:Tick|undefined,id:string,now=Date.now()):q is Tick{
 const t=q?Date.parse(q.timestamp):NaN;
 return !!q&&q.instrumentId.toUpperCase()===id.toUpperCase()&&q.delayed===false&&q.price>0&&Number.isFinite(q.price)&&t<=now+1000&&now-t<20000;
}
export function displayPnl(mark:number,entry:number,units:number,rate=1){
 if(![mark,entry,units,rate].every(Number.isFinite)||mark<=0||entry<=0||rate<=0)return null;
 const pnl=(mark-entry)*units*rate;
 return Number.isFinite(pnl)?pnl:null;
}
export function dcxTrade(payload:unknown){
 try{
  const raw=typeof payload==="string"?JSON.parse(payload):payload;
  const row=typeof raw?.data==="string"?JSON.parse(raw.data):raw?.data??raw;
  if(!/^[A-Z]-[A-Z0-9]+_[A-Z0-9]+$/.test(row.s)||!["spot","f"].includes(row.pr))return null;
  const price=Number(row.p),t=providerQuoteTime(row.T);
  if(!t||Date.now()-t>=20000||!Number.isFinite(price)||price<=0)return null;
  return {instrumentId:(row.pr==="f"?"coindcx-futures:":"coindcx:")+row.s,symbol:row.s.slice(2).replace("_","/"),price,timestamp:new Date(t).toISOString(),source:"provider",provider:"coindcx",delayed:false};
 }catch{return null}
}
