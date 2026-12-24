export type PaperDisplayRate={rate:number;observedAt:string;reference?:"Frankfurter"};
export function paperMoney(value:unknown,currency:string,quote:PaperDisplayRate|null|undefined,now=Date.now()){
  if(typeof value!=="number"||!Number.isFinite(value)||!["INR","USD"].includes(currency))return {primary:"Unavailable",secondary:null};
  const timestamp=Date.parse(quote?.observedAt??"");
  const valid=quote&&Number.isFinite(quote.rate)&&quote.rate>0&&Number.isFinite(timestamp)&&timestamp<=now+1000&&now-timestamp<=(quote.reference==="Frankfurter"?4*86400000:20000);
  const label=quote?.reference?" · "+quote.reference+" "+quote.observedAt.slice(0,10):"";
  const fmt=(amount:number,code:string)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:code,maximumFractionDigits:2}).format(amount);
  if(currency==="INR")return {primary:fmt(value,"INR"),secondary:valid?"≈ "+fmt(value/quote.rate,"USD")+label:null};
  return {primary:valid?"≈ "+fmt(value*quote.rate,"INR")+label:"INR equivalent unavailable",secondary:fmt(value,"USD")+" (account currency)"};
}
