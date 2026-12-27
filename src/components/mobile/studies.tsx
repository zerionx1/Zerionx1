"use client";
import {validChoice,type Choice} from "@/lib/charts/indicator-scope";
import Link from "next/link";
import {useEffect,useState} from "react";
import {rules,profiles,validSetting,type Setting} from "@/lib/strategy/chart-rules";
import {useTradingMode} from "./trading-mode";
export function useStudies(){
 const {owner}=useTradingMode();
 const [items,setItems]=useState<Setting[]>([]);
 const [choices,setChoices]=useState<Choice[]>([]);
 const [ready,loaded]=useState(false);
 const [busy,saving]=useState(false);
 const [message,notify]=useState("");
 const [attempt,retry]=useState(0);
 useEffect(()=>{
  if(!owner)return;
  const c=new AbortController();
  fetch("/api/account/preferences?kind=chart-rules-v1",{cache:"no-store",signal:c.signal}).then(async r=>{
   if(!r.ok)throw Error();
   const body=await r.json();
   const raw=body.data?.payload?.items??[];
   if(!Array.isArray(raw)||!raw.every(validSetting))throw Error();
   if(!c.signal.aborted){setItems(raw);const prefs=body.data?.payload?.indicators;setChoices(Array.isArray(prefs)?prefs.filter(validChoice):[]);loaded(true);notify("")}
  }).catch(()=>{if(!c.signal.aborted)notify("Couldn’t load your strategies.")});
  return ()=>c.abort()
 },[owner,attempt]);
 async function save(next:Setting[],indicators=choices){
  if(!ready||busy)return;
  const before=items;
  const original=choices;setChoices(indicators);setItems(next);saving(true);notify("");
  try{
   const r=await fetch("/api/account/preferences",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({kind:"chart-rules-v1",payload:{items:next,indicators}})});
   if(!r.ok||!(await r.json()).ok)throw Error();
  }catch{setChoices(original);setItems(before);notify("Couldn’t save your changes. Please retry.")}
  finally{saving(false)}
 }
 return {items,choices,ready,busy,save,message,reload:()=>retry(x=>x+1)};
}
export function Library(){
 const {items,ready,busy,save,message,reload}=useStudies();
 const [market,choose]=useState<keyof typeof profiles>("India");
 const {owner}=useTradingMode();
 const [selected,select]=useState<{chart:string;symbol:string}>();
 const [all,applyAll]=useState(true);
 useEffect(()=>{try{
 const q=new URLSearchParams(sessionStorage.getItem("zx-mode-"+owner+"-chart")||"");
 const chart=q.get("instrument"),symbol=q.get("symbol");
 if(chart&&symbol)select({chart,symbol});
 }catch{}},[owner]);
 const scope=all?undefined:selected;
 const [problem,warn]=useState("");
 const [fast,slow]=profiles[market];
 function controls(row:Setting){
  return <div className="z-row"><button disabled={busy} className="z-solid" onClick={()=>void save(items.map(s=>s.id===row.id?{...s,hidden:!s.hidden}:s))}>{row.hidden?"Show":"Hide"}</button>
  <button disabled={busy} className="z-control" onClick={()=>void save(items.filter(s=>s.id!==row.id))}>Uninstall</button></div>
 }
 return <section className="z-library"><div className="z-row"><h1>Strategies</h1><Link className="z-control" href="/dashboard/charts">Charts ↗</Link></div>
 <p>Choose where to display each strategy. Orders need your approval.</p>
 <div className="z-mode" aria-label="Install strategy on"><button aria-pressed={all} onClick={()=>applyAll(true)}>All charts</button>
 <button disabled={!selected} aria-pressed={!all} onClick={()=>applyAll(false)}>{selected?.symbol||"Open a chart first"}</button></div>
 {message&&<p role="alert">{message} <button onClick={reload}>Retry</button></p>}
 {!!items.length&&<section className="z-card z-library"><h2>Installed · {items.length}</h2>{items.map(s=><div key={s.id}><b>{s.name}</b><p>{rules[s.rule]![0]} · {s.fast}/{s.slow} · {s.hidden?"Hidden":s.symbol||"All charts"}</p>{controls(s)}</div>)}</section>}
 <form className="z-card" onSubmit={e=>{
  e.preventDefault();const data=new FormData(e.currentTarget);
  const row={...scope,id:crypto.randomUUID(),rule:Number(data.get("rule")),fast:Number(data.get("fast")),slow:Number(data.get("slow")),name:String(data.get("name")??"").trim(),hidden:false};
  if(!validSetting(row)){warn("Use a name and two periods from 2 to 200. The first must be shorter.");return}
  warn("");void save([...items,row])
 }}>
 <h2>Custom strategy</h2>
 <label>Strategy name<input name="name" maxLength={40} placeholder="My setup" required/></label>
 <label>Rule<select name="rule" className="w-full">{rules.map(([name],i)=><option key={i} value={i}>{name}</option>)}</select></label>
 <div className="z-split"><label>Fast period<input name="fast" type="number" required min={2} max={199} defaultValue={9}/></label><label>Slow period<input name="slow" type="number" required min={3} max={200} defaultValue={21}/></label></div>
 {problem&&<p role="alert">{problem}</p>}
 <button disabled={!ready||busy} className="z-solid">Install on {scope?.symbol||"all charts"}</button>
 </form>
 <h2>Presets</h2>
 <div className="z-mode" role="group" aria-label="Preset profile">{(Object.keys(profiles) as (keyof typeof profiles)[]).map(m=><button style={{flex:1,paddingInline:4}} aria-pressed={market===m} key={m} onClick={()=>choose(m)}>{m}</button>)}</div>
 <div className="z-strategies">{rules.map(([name,description],rule)=>{
  const id=market+"-"+rule+(scope?.chart?"@"+scope.chart:""),row=items.find(s=>s.id===id);
  return <article key={id} className="z-card"><strong>{name}</strong><p>{description}</p><small>{market} · {fast}/{slow}</small>
  {row?controls(row):<div className="z-row"><button disabled={!ready||busy} className="z-solid" onClick={()=>void save([...items,{...scope,name:market+" · "+name,fast,slow,rule,id,hidden:false}])}>Install</button></div>}</article>
 })}</div></section>
}
