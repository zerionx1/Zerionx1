export const coreSymbols=["NIFTY 50","BANKNIFTY","XAUUSD","XRP/USDT","BTC/USDT","ETH/USDT"] as const;

// Normalize display names only. Never use a display alias as a broker order ID.
export function symbolKey(value:unknown):string{
 const normalized=String(value??"").toUpperCase().replace(/[\s/_-]+/g,"");
 if(normalized==="NIFTY")return "NIFTY50";
 if(normalized==="NIFTYBANK")return "BANKNIFTY";
 return normalized;
}
