// Provider timestamps must represent the market event, not the HTTP fetch time.
export function providerQuoteTime(value:unknown):number|null {
 if(value===null||value===undefined||value==="")return null;
 let time=typeof value==="number"?value:typeof value==="string"&&/^\d+(?:\.\d+)?$/.test(value.trim())?Number(value):typeof value==="string"?Date.parse(value):NaN;
 if(!Number.isFinite(time)||time<=0)return null;
 if(time>10_000_000_000_000)time=Math.floor(time/1000);
 else if(time<10_000_000_000)time*=1000;
 if(time>Date.now()+1000||time<946684800000)return null;
 return time;
}
export function isRecentMarketEvent(value:unknown,maxAgeMs=20000){
 const time=providerQuoteTime(value);
 return time!==null&&Date.now()-time<=maxAgeMs;
}
