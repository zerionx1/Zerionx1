/** Zerion's internal INR paper ledger. Indicative quotes are simulation-only. */
const currencies=new Set("USD EUR GBP JPY CHF CAD AUD NZD SEK NOK DKK PLN CZK HUF TRY ZAR MXN BRL SGD HKD CNH CNY INR IDR KRW THB MYR PHP TWD ILS AED SAR QAR BHD KWD OMR EGP RON CLP COP PEN ARS RUB ISK UAH KZT VND NGN PKR BDT LKR JOD".split(" "));
export type FxQuote={symbol:string;bid:number;ask:number;eventTime:number;quality:"indicative"|"stale";executable:false};
export type FxMark={pair:FxQuote;quoteUsd:FxQuote|null;usdInr:FxQuote|null};
export type FxPosition={id:string;symbol:string;side:"buy"|"sell";units:number;entry:number;marginPaise:number;openedAt:number};
export type FxDeal={id:string;symbol:string;side:FxPosition["side"];units:number;entry:number;exit:number;profitPaise:number;closedAt:number};
export type FxLedger={version:2;currency:"INR";balancePaise:number;positions:FxPosition[];history:FxDeal[];requests:Record<string,string>};
export type OpenFx={requestId:string;symbol:string;side:FxPosition["side"];units:number};
const MAX_REQUESTS=5000, MAX_POSITIONS=20;
export function forexPair(symbol:string){
  const key=symbol.trim().toUpperCase().replace("/","");
  const base=key.slice(0,3),quote=key.slice(3);
  if(!/^[A-Z]{6}$/.test(key)||base===quote||!currencies.has(base)||!currencies.has(quote))throw new Error("Unsupported standard currency pair");
  return {symbol:key,base,quote};
}
export function validateFxQuote(quote:FxQuote,symbol:string,now:number){
  if(!quote||quote.symbol!==symbol||quote.executable!==false||quote.quality!=="indicative"||![quote.bid,quote.ask,quote.eventTime].every(Number.isFinite)||quote.bid<=0||quote.ask<quote.bid||quote.eventTime>now+1000||now-quote.eventTime>20000)throw new Error("Fresh indicative bid and ask required");
  return quote;
}
function paise(amount:number,round=Math.round){const value=round(amount*100);if(!Number.isSafeInteger(value))throw new Error("Amount outside simulator limits");return value===0?0:value;}
function usdRates(symbol:string,mark:FxMark,now:number){
  const pair=forexPair(symbol),q=validateFxQuote(mark.pair,pair.symbol,now);
  if(pair.quote==="USD")return {q,bid:1,ask:1};
  if(pair.base==="USD")return {q,bid:1/q.ask,ask:1/q.bid};
  if(!mark.quoteUsd)throw new Error("USD conversion quote unavailable");
  if(mark.quoteUsd.symbol===pair.quote+"USD"){
    const r=validateFxQuote(mark.quoteUsd,pair.quote+"USD",now);return {q,bid:r.bid,ask:r.ask};
  }
  const r=validateFxQuote(mark.quoteUsd,"USD"+pair.quote,now);return {q,bid:1/r.ask,ask:1/r.bid};
}
export function usdInrRates(quote:FxQuote|null,now:number){
  if(!quote)throw new Error("INR conversion quote unavailable");
  if(quote.symbol==="USDINR"){const q=validateFxQuote(quote,"USDINR",now);return {bid:q.bid,ask:q.ask};}
  const q=validateFxQuote(quote,"INRUSD",now);return {bid:1/q.ask,ask:1/q.bid};
}
function inrRates(symbol:string,mark:FxMark,now:number){
  const pair=forexPair(symbol),q=validateFxQuote(mark.pair,pair.symbol,now);
  if(pair.quote==="INR")return {q,bid:1,ask:1};
  if(pair.base==="INR")return {q,bid:1/q.ask,ask:1/q.bid};
  const usd=usdRates(symbol,mark,now),inr=usdInrRates(mark.usdInr,now);
  return {q,bid:usd.bid*inr.bid,ask:usd.ask*inr.ask};
}
function pnl(position:FxPosition,mark:FxMark,now:number){
  const {q,bid,ask}=inrRates(position.symbol,mark,now);
  const exit=position.side==="buy"?q.bid:q.ask;
  const profit=(exit-position.entry)*position.units*(position.side==="buy"?1:-1);
  return {exit,profitPaise:paise(profit*(profit>=0?bid:ask))};
}
function key(id:string){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error("Invalid paper request ID");
  return id.toLowerCase();
}
export function requestFingerprint(input:OpenFx|string){
  return typeof input==="string"?JSON.stringify(["close",input]):JSON.stringify(["open",forexPair(input.symbol).symbol,input.side,input.units]);
}
export function replayed(ledger:FxLedger,requestId:string,fingerprint:string){
  const id=key(requestId),existing=ledger.requests[id];
  if(existing!==undefined&&existing!==fingerprint)throw new Error("Paper request ID already used for another action");
  return existing!==undefined;
}
function recordRequest(ledger:FxLedger,requestId:string,fingerprint:string){
  if(Object.keys(ledger.requests).length>=MAX_REQUESTS)throw new Error("Paper ledger request capacity reached; archive review required");
  return {...ledger.requests,[key(requestId)]:fingerprint};
}
export function createFxLedger(balance:number):FxLedger{
  if(!Number.isFinite(balance)||balance<1000||balance>100_000_000)throw new Error("Virtual starting balance must be INR 1,000–100,000,000");
  return {version:2,currency:"INR",balancePaise:paise(balance),positions:[],history:[],requests:{}};
}
export function markFxLedger(ledger:FxLedger,marks:ReadonlyMap<string,FxMark>,now:number){
  const positions=ledger.positions.map(position=>{
    const mark=marks.get(position.symbol);
    try{return {...position,...(mark?pnl(position,mark,now):{exit:null,profitPaise:null})};}
    catch{return {...position,exit:null,profitPaise:null};}
  });
  const marginPaise=ledger.positions.reduce((sum,p)=>sum+p.marginPaise,0);
  const equityPaise=positions.some(p=>p.profitPaise===null)?null:ledger.balancePaise+positions.reduce((sum,p)=>sum+(p.profitPaise??0),0);
  return {positions,marginPaise,equityPaise,freeMarginPaise:equityPaise===null?null:equityPaise-marginPaise};
}
export function openFx(ledger:FxLedger,input:OpenFx,marks:ReadonlyMap<string,FxMark>,now:number):FxLedger{
  const pair=forexPair(input.symbol),fingerprint=requestFingerprint(input);
  if(replayed(ledger,input.requestId,fingerprint))return ledger;
  // Keep space for a close request for every open position.
  if(Object.keys(ledger.requests).length+ledger.positions.length+2>MAX_REQUESTS)throw new Error("Paper ledger request capacity reached");
  if(input.side!=="buy"&&input.side!=="sell"||!Number.isSafeInteger(input.units)||input.units<1||input.units>1_000_000||ledger.positions.length>=MAX_POSITIONS)throw new Error("Unsupported paper order");
  const mark=marks.get(pair.symbol);if(!mark)throw new Error("Paper quote unavailable");
  const {q,ask}=inrRates(pair.symbol,mark,now),entry=input.side==="buy"?q.ask:q.bid;
  // Fully collateralised 1x INR model. Use the ask-side notional for margin.
  const marginPaise=paise(pair.base==="INR"?input.units:input.units*q.ask*ask,Math.ceil);
  const account=markFxLedger(ledger,marks,now);
  const position={id:key(input.requestId),symbol:pair.symbol,side:input.side,units:input.units,entry,marginPaise,openedAt:now};
  const openingLoss=pnl(position,mark,now).profitPaise;
  if(account.freeMarginPaise===null||marginPaise<=0||account.freeMarginPaise+openingLoss<marginPaise)throw new Error("Insufficient verified virtual free margin");
  return {...ledger,positions:[...ledger.positions,position],requests:recordRequest(ledger,input.requestId,fingerprint)};
}
export function closeFx(ledger:FxLedger,requestId:string,positionId:string,mark:FxMark,now:number):FxLedger{
  const fingerprint=requestFingerprint(positionId);
  if(replayed(ledger,requestId,fingerprint))return ledger;
  const position=ledger.positions.find(p=>p.id===positionId);
  if(!position)throw new Error("Paper position is no longer open");
  const result=pnl(position,mark,now),balancePaise=ledger.balancePaise+result.profitPaise;
  if(!Number.isSafeInteger(balancePaise))throw new Error("Virtual balance outside simulator limits");
  return {...ledger,balancePaise,positions:ledger.positions.filter(p=>p.id!==positionId),history:[...ledger.history,{id:key(requestId),symbol:position.symbol,side:position.side,units:position.units,entry:position.entry,exit:result.exit,profitPaise:result.profitPaise,closedAt:now}],requests:recordRequest(ledger,requestId,fingerprint)};
}
