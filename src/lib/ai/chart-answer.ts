import {tradeGeometry} from "@/lib/risk/trade-geometry";

// The model has no access to execution. Only render internally consistent conditional levels.
export function chartAnswer(raw:string){
 const text=raw.replace(/\*\*/g,"").trim();
 const wait="WAIT · No verified 1:3 setup on this image. Check the latest chart or scan Ideas.";
 if(/^WAIT\b/i.test(text))return text.split("\n")[0]!.slice(0,190);
 const value=(label:string)=>{
  const m=new RegExp("^"+label+"\\s*[:=-]?\\s*[$₹]?([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*$","im").exec(text);
  return Number(m?.[1]?.replaceAll(",",""));
 };
 const side=/^(BUY|SELL)\b/im.exec(text)?.[1]?.toLowerCase();
 if(side!=="buy"&&side!=="sell")return wait;
 const entry=value("Entry"),stop=value("SL"),target=value("Target");
 const g=tradeGeometry(side,entry,stop,target);
 if(!g.valid||g.riskReward+1e-9<3)return wait;
 const trigger=/^Trigger\s*[:=-]?\s*(.+)$/im.exec(text)?.[1]?.trim();
 if(!trigger)return wait;
 return ["Chart only · "+side.toUpperCase()+" if confirmed","Trigger · "+trigger.slice(0,150),"Entry · "+entry,"SL · "+stop,"Target · "+target,"Risk / reward · 1:"+g.riskReward.toFixed(2),"Check the current price before review."].join("\n");
}
