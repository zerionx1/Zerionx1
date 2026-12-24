"use client";
import {useEffect,useState,useRef} from "react";
import {useTradingMode} from "@/components/mobile/trading-mode";
import {executionPolicy} from "@/config/execution";
import {reviewLevels} from "@/lib/risk/review-levels";
import {expiryOf} from "@/lib/notifications/opportunity-display";
type Row={id:string;opportunity_id:string;event_data:Record<string,unknown>};
function Ticket({row}:{row:Row}){
 const {mode}=useTradingMode(),d=row.event_data;
 const [message,show]=useState(""),[busy,setBusy]=useState(false);
 const sending=useRef(false);
 const live=mode==="live",label=live?"Real":"Paper";
 const dir=String(d.direction).toLowerCase();
 const side=dir==="long-watch"||dir==="long"||dir==="buy"?"buy":dir==="short-watch"||dir==="short"||dir==="sell"?"sell":null;
 const entry=Number(d.entry),stop=Number(d.stopLoss);
 if(!side||!(entry>0)||!(stop>0)||!Number(d.target))return null;
 const symbol=String(d.symbol);
 return <form className="z-card z-library" onSubmit={async event=>{
  event.preventDefault();if(sending.current)return;
  const form=new FormData(event.currentTarget),quantity=Number(form.get("quantity"));
  const levels=reviewLevels(side,entry,stop,Number(form.get("stop")),Number(form.get("target")));
  if(!levels||!Number.isFinite(quantity)||quantity<=0){show("Check quantity, keep the stop within the suggested risk and set at least 1:3 reward.");return}
  if((expiryOf(d)??0)<=Date.now()){show("This idea has expired.");return}
  if(!window.confirm(label+" · "+side.toUpperCase()+" "+symbol+" × "+quantity+"\nEntry "+entry+" · SL "+levels.stopLoss+" · Target "+levels.takeProfit+"\n"+(live?"Real funds at risk.":"Virtual funds.")+" Approve?"))return;
  sending.current=true;setBusy(true);show("");
  try{
   const r=await fetch("/api/agents/opportunities/"+encodeURIComponent(row.opportunity_id)+"/approve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmed:true,mode,quantity,entry,side,symbol,...levels,autoTrailing:form.has("trailing")})});
   const body=await r.json();
   if(!r.ok){show(body.error?.message??"Couldn’t confirm. Check orders before retrying.");return}
   await fetch("/api/notifications/inbox",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:row.id})}).catch(()=>{});
   location.replace("/dashboard/positions?mode="+mode);
  }catch{show("Check your orders before retrying.")}
  finally{sending.current=false;setBusy(false)}
 }}>
 <div className="z-row"><h2>{symbol}</h2><strong>{label} · {side.toUpperCase()}</strong></div>
 <p>Entry {entry} · {d.probabilityState==="calibrated"&&Number(d.probabilitySample)>=40&&d.probability!=null?"Historical estimate "+Number(d.probability)+"%":"Collecting results"} ({Number(d.probabilitySample)||0} samples)</p>
 <div className="z-split"><label>Stop loss<input type="number" step="any" name="stop" required defaultValue={stop}/></label><label>Target<input type="number" step="any" name="target" required defaultValue={Number(d.target)}/></label></div>
 <label>Quantity<input type="number" name="quantity" min="0.000001" step="any" defaultValue="1" required/></label>
 <label><input type="checkbox" name="trailing" style={{width:"auto",display:"inline"}}/> Trail stop loss</label>
 <small>Minimum reward to risk is 3:1. Estimates apply to the original setup. Prices can change and losses are possible.</small>
 <button disabled={busy||(live&&!executionPolicy.allowLiveExecution)} className="z-solid">{busy?"Submitting…":live&&!executionPolicy.allowLiveExecution?"Real orders unavailable":"Approve "+label+" order"}</button>
 {message&&<p role="alert">{message}</p>}</form>
}
export function AgentOpportunityInbox(){
 const [rows,set]=useState<Row[]>([]),[message,status]=useState("Loading ideas…");
 useEffect(()=>{
  const c=new AbortController();let timer:number;
  async function load(){
   try{
    const r=await fetch("/api/notifications/inbox",{cache:"no-store",signal:c.signal});
    if(!r.ok)throw Error();
    const b=await r.json();
    const active=(b.data.notifications as Row[]).filter(row=>row.opportunity_id&&row.event_data&&(expiryOf(row.event_data)??0)>Date.now());
    if(!c.signal.aborted){set(active);status(active.length?"":"No active trade ideas.")}
   }catch{if(!c.signal.aborted){set([]);status("Trade ideas unavailable. Retrying…")}}
   if(!c.signal.aborted)timer=window.setTimeout(load,20000);
  }
  void load();return()=>{c.abort();clearTimeout(timer)}
 },[]);
 return <section className="z-library"><h2>Trade ideas</h2>{message&&<p>{message}</p>}{rows.map(row=><Ticket key={[row.opportunity_id,row.event_data.entry,row.event_data.stopLoss,row.event_data.direction].join("-")} row={row}/>)}</section>
}
