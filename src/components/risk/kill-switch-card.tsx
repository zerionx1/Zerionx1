"use client";
import { useCallback,useEffect,useState } from "react";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";

export function KillSwitchCard(){
 const [enabled,setEnabled]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const load=useCallback(async()=>{
  try{const r=await fetch("/api/risk/kill-switch",{cache:"no-store"}),b=await r.json();if(!r.ok||typeof b.data?.killSwitch?.enabled!=="boolean")throw new Error();setEnabled(b.data.killSwitch.enabled);setMessage("");}
  catch{setEnabled(null);setMessage("Safety status unavailable. New entries may be blocked. Try again.");}
 },[]);
 useEffect(()=>{void load()},[load]);
 async function change(next:boolean){
  if(!next&&!window.confirm("Resume new entries? Your other risk limits still apply."))return;
  setBusy(true);setMessage("");
  try{const r=await fetch("/api/risk/kill-switch",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({enabled:next})}),b=await r.json();if(!r.ok||b.data?.killSwitch?.enabled!==next)throw new Error();setEnabled(next);setMessage(next?"New entries paused. Existing positions stay open.":"Entry pause removed. Other risk limits still apply.");}
  catch{setEnabled(null);setMessage("Unable to confirm the change. Refresh safety status.");}
  finally{setBusy(false)}
 }
 return <section className="panel p-5 space-y-3"><div className="flex items-center gap-2"><ShieldAlert className="h-5 w-5"/><h3>Emergency stop</h3></div><p className="text-sm">Pause new orders through Zerion. This does not cancel pending broker orders or close existing positions.</p><strong role="status">{enabled===null?"Status not confirmed":enabled?"New entries paused":"Entry pause is off"}</strong><div className="flex flex-wrap gap-2"><button type="button" className="zx-primary-action" disabled={busy||enabled===true} onClick={()=>void change(true)}>Pause new entries</button><button type="button" className="zx-secondary-action" disabled={busy||enabled!==true} onClick={()=>void change(false)}>Resume entries</button><button type="button" className="zx-secondary-action" disabled={busy} onClick={()=>void load()}>Refresh</button></div>{message&&<p role="status" className="text-sm">{message}</p>}<Link href="/dashboard/positions" className="underline text-sm">Review open positions</Link></section>
}
