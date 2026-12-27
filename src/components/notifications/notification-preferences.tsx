"use client";
import {useEffect,useState} from "react";
import {registerPush} from "@/components/mobile/register-push";
const defaults={push:false,trade_fills:true,risk_events:true,market_alerts:true};
const labels={push:"Push notifications",trade_fills:"Orders and fills",risk_events:"Risk alerts",market_alerts:"Trade ideas"};
export function NotificationPreferences(){
 const [prefs,set]=useState(defaults),[state,message]=useState(""),[busy,block]=useState(true);
 useEffect(()=>{fetch("/api/account/preferences?kind=notifications",{cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const b=await r.json();set({...defaults,...b.data?.payload});block(false)}).catch(()=>message("Couldn’t load settings. Try again."))},[]);
 async function save(){
  block(true);message("");
  try{
   const delivery=prefs.push?await registerPush():null;
   const r=await fetch("/api/account/preferences",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({kind:"notifications",payload:prefs})});
   if(!r.ok)throw Error();
   message(delivery?"Saved · "+delivery+" enabled on this device":"Saved · Push off");
  }catch{message("Couldn’t save. Check your connection and notification permissions.")}
  finally{block(false)}
 }
 return <section className="z-card z-library"><h2>Alerts</h2>{(Object.keys(labels) as (keyof typeof labels)[]).map(k=><label className="z-row" key={k}><span>{labels[k]}</span><input style={{width:22,height:22}} type="checkbox" disabled={busy} checked={prefs[k]} onChange={e=>set({...prefs,[k]:e.target.checked})}/></label>)}
 <small>Alert details can appear on the lock screen. Trade ideas open for review.</small>
 <button className="z-solid" disabled={busy} onClick={save}>Save alert settings</button><p role="status">{state}</p></section>
}
