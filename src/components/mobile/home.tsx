"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ArrowUpRight,ChevronRight,Eye,EyeOff,RefreshCw} from "lucide-react";
import {coreSymbols,symbolKey as key} from "@/config/core-symbols";
import {isRecentMarketEvent} from "@/lib/market-data/quote-time";
import {paperMoney,type PaperDisplayRate} from "@/lib/forex-paper/display-money";
import {LiveTradingCommandCenter} from "@/components/live/live-trading-command-center";
import type {MarketQuote} from "@/types/market";
import type {PaperAccount} from "@/types/paper-trading";
import {useTradingMode} from "./trading-mode";
export function MarketBoard({group="all"}:{group?:"india"|"forex"|"crypto"|"all"}){
 const groupsToShow=["india","forex","crypto"];
 const [quotes,setQuotes]=useState<MarketQuote[]>([]),[loading,setLoading]=useState(true),[refresh,reload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  const timers:number[]=[];
  const groups=[coreSymbols.slice(0,2),coreSymbols.slice(2,4),coreSymbols.slice(4)].filter((_,i)=>group==="all"||["india","forex","crypto"][i]===group);
  let pending=groups.length;
  async function load(group:typeof groups[number],first=false){
   const requested=new Set(group.map(key));
   let rows:MarketQuote[]=[];
   const request=new AbortController();
   const timeout=window.setTimeout(()=>request.abort(),8000);
   const abort=()=>request.abort();
   controller.signal.addEventListener("abort",abort);
   try{
    const r=await fetch("/api/markets/quotes?symbols="+encodeURIComponent(group.join(",")),{cache:"no-store",signal:request.signal});
    const b=await r.json();
    if(r.ok&&Array.isArray(b.data))rows=b.data.filter((q:MarketQuote)=>typeof q?.symbol==="string"&&requested.has(key(q.symbol)));
   }catch{/* A missing quote only affects its market. */}
   finally{clearTimeout(timeout);controller.signal.removeEventListener("abort",abort)}
   if(controller.signal.aborted)return;
   setQuotes(old=>[...old.filter(q=>!requested.has(key(q.symbol))),...rows]);
   if(first&&--pending===0)setLoading(false);
   timers[groups.indexOf(group)]=window.setTimeout(()=>{if(!document.hidden)void load(group)},10000);
  }
  function focus(){if(!document.hidden)reload(v=>v+1)}
  groups.forEach(group=>void load(group,true));
  document.addEventListener("visibilitychange",focus);
  return()=>{controller.abort();timers.forEach(clearTimeout);document.removeEventListener("visibilitychange",focus)};
 },[refresh,group]);
 return <section className="z-card z-board"><div className="z-row"><h2><Link href="/dashboard/markets">Markets ↗</Link></h2><button className="z-icon" aria-label="Refresh markets" onClick={()=>reload(v=>v+1)}><RefreshCw size={18}/></button></div>
 {coreSymbols.map((s,i)=>{
  if(group!=="all"&&groupsToShow[Math.floor(i/2)]!==group)return null;
  const q=quotes.find(x=>x.source==="provider"&&key(x.symbol)===key(s)&&Number.isFinite(x.price)&&x.price>0);
  const fresh=q&&!q.delayed&&isRecentMarketEvent(q.timestamp);
  return <Link key={s} href={"/dashboard/charts?symbol="+encodeURIComponent(s)}><span className="z-code">{["N","B","Au","€","₿","Ξ"][i]}</span><span><strong>{s}</strong><small>{i<2?"India · INR":i<4?"Forex · USD":"Crypto · USDT"}</small></span><span className="z-quote"><b>{q?q.price.toLocaleString("en-IN",{maximumFractionDigits:5}):"—"}</b><small>{fresh?"Live":q?"Last quote":loading?"Updating…":"No quote"}</small></span><ChevronRight size={16}/></Link>
 })}</section>
}
export function MobileHome({account,rate}:{account:PaperAccount|null;rate:PaperDisplayRate|null}){
 const {mode}=useTradingMode();
 const [hide,setHide]=useState(false);
 const [conversion,setConversion]=useState(rate);
 useEffect(()=>{if(!rate)return;const id=window.setTimeout(()=>setConversion(null),Math.max(0,Date.parse(rate.observedAt)+(rate.reference?4*86400000:20000)-Date.now()));return()=>clearTimeout(id)},[rate]);
 const money=(x:unknown)=>paperMoney(x,account?.currency??"INR",conversion);
 const equity=money(account?.equity);
 return <main className="z-home">
 {mode==="paper"?<section className="z-card z-balance"><div className="z-row"><span>Paper balance</span><button className="z-icon" aria-label={hide?"Show balance":"Hide balance"} onClick={()=>setHide(v=>!v)}>{hide?<EyeOff size={19}/>:<Eye size={19}/>}</button></div>
 <h1>{hide?"••••••":equity.primary}</h1>{!hide&&equity.secondary&&<p>{equity.secondary}</p>}
 {account?<div className="z-split"><span>Available<b>{hide?"••••":money(account.buyingPower).primary}</b></span><span>Total P&amp;L<b>{hide?"••••":money(account.totalPnl).primary}</b></span></div>:<button onClick={()=>location.reload()}>Retry</button>}
 <Link href="/dashboard/paper/account">Manage funds<ArrowUpRight size={16}/></Link></section>:<LiveTradingCommandCenter compact/>}
 <div className="z-actions"><Link className="z-solid" href={mode==="paper"?"/dashboard/paper/order":"/dashboard/brokers"}>{mode==="paper"?"Paper order":"Brokers"}<ArrowUpRight size={17}/></Link><Link className="z-solid" href="/dashboard/notifications">Trade ideas<ChevronRight size={17}/></Link></div>
 <MarketBoard/><div className="z-card zx-links">{[["markets","Markets"],["markets/fno","Option chain"],["brokers","Connect brokers"],["ai","AI chat"]].map(([to,title])=><Link key={to} href={"/dashboard/"+to}>{title}<ArrowUpRight size={16}/></Link>)}</div></main>
}
