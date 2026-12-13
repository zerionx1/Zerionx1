import type { PaperOrderInput } from "@/lib/validation/paper-order";
export function paperRequestIdentity(key:string|null,input:PaperOrderInput){
 if(key===null)return null;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))throw new Error("Invalid order reference");
 // Fixed field order; omit confirmation flag and server-derived fill information.
 const fingerprint=JSON.stringify([input.instrumentId??null,input.symbol,input.market,input.side,input.type,input.quantity,input.limitPrice??null,input.stopPrice??null,input.stopLoss??null,input.targetPrice??null,input.maxLoss??null,input.maxProfit??null]);
 return {clientOrderId:"ZX1-REQ-"+key.toLowerCase(),fingerprint};
}
