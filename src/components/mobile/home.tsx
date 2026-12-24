"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ArrowUpRight,ChevronRight,Eye,EyeOff,RefreshCw} from "lucide-react";
import {coreSymbols} from "@/config/core-symbols";
import {isRecentMarketEvent} from "@/lib/market-data/quote-time";
import {paperMoney,type PaperDisplayRate} from "@/lib/forex-paper/display-money";
import {LiveTradingCommandCenter} from "@/components/live/live-trading-command-center";
import type {MarketQuote} from "@/types/market";
import type {PaperAccount} from "@/types/paper-trading";
import {useTradingMode} from "./trading-mode";
const key=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,"").replace("NIFTYBANK","BANKNIFTY");
function MarketBoard(){
 const [quotes,setQuotes]=useState<MarketQuote[]>([]),[loading,setLoading]=useState(true),[refresh,reload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  let timer:number;
  async function load(){
   try{
    const r=await fetch("/api/markets/quotes?symbols="+encodeURIComponent(coreSymbols.join(",")),{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
    const b=await r.json();
    if(!controller.signal.aborted)setQuotes(r.ok&&Array.isArray(b.data)?b.data:[]);
   }catch{if(!controller.signal.aborted)setQuotes([])}
   if(!controller.signal.aborted){setLoading(false);timer=window.setTimeout(()=>{if(!document.hidden)void load()},10000)}
  }
  function focus(){if(!document.hidden)reload(v=>v+1)}
  void load();document.addEventListener("visibilitychange",focus);
  return()=>{controller.abort();clearTimeout(timer);document.removeEventListener("visibilitychange",focus)};
 },[refresh]);
 return <section className="z-card z-board"><div className="z-row"><h2>Markets</h2><button className="z-icon" aria-label="Refresh markets" onClick={()=>reload(v=>v+1)}><RefreshCw size={18}/></button></div>
 {coreSymbols.map((s,i)=>{
  const q=quotes.find(x=>x.source==="provider"&&key(x.symbol)===key(s)&&Number.isFinite(x.price)&&x.price>0);
  const fresh=q&&!q.delayed&&isRecentMarketEvent(q.timestamp);
  return <Link key={s} href={"/dashboard/charts?symbol="+encodeURIComponent(s)}><span className="z-code">{["N","B","Au","X","₿","Ξ"][i]}</span><span><strong>{s}</strong><small>{i<2?"India · INR":i===2?"Gold · USD":"Crypto · USDT"}</small></span><span className="z-quote"><b>{q?q.price.toLocaleString("en-IN",{maximumFractionDigits:5}):"—"}</b><small>{fresh?"Live":q?"Last quote":loading?"Updating…":"No quote"}</small></span><ChevronRight size={16}/></Link>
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
 <MarketBoard/></main>
}
