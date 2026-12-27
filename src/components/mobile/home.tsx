"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ArrowUpRight,ChevronRight,Eye,EyeOff,RefreshCw,Bell,Layers,MessageCircle,ChartCandlestick,History,ShieldCheck} from "lucide-react";
import {coreSymbols,symbolKey as key} from "@/config/core-symbols";
import {isRecentMarketEvent} from "@/lib/market-data/quote-time";
import {paperMoney,type PaperDisplayRate} from "@/lib/forex-paper/display-money";
import {LiveTradingCommandCenter} from "@/components/live/live-trading-command-center";
import type {MarketQuote} from "@/types/market";
import type {PaperPosition,PaperAccount} from "@/types/paper-trading";
import dynamic from "next/dynamic";
import {useZerionMarketStream} from "@/hooks/use-zerion-market-stream";
import {usableTick} from "@/lib/market-data/display-tick";
import {useTradingMode} from "./trading-mode";
const HomeChart=dynamic(()=>import("@/components/markets/zerion-provider-chart").then(m=>m.ZerionProviderChart),{ssr:false,loading:()=> <p role="status">Loading chart…</p>});
function ChartPreview(){
 const {owner}=useTradingMode();
 const memory="zx-home-chart-"+owner;
 useEffect(()=>{try{const saved=sessionStorage.getItem(memory);if(saved&&coreSymbols.some(x=>x===saved))setSymbol(saved)}catch{}},[memory]);
 const [symbol,setSymbol]=useState<string>(coreSymbols[0]);
 return <section className="z-card z-preview">
  <div className="z-row"><h2>Market chart</h2><Link className="z-control" href={"/dashboard/charts?symbol="+encodeURIComponent(symbol)}>Full chart <ArrowUpRight size={16}/></Link></div>
  <div className="z-symbols" role="group" aria-label="Chart instrument">{coreSymbols.map(s=><button key={s} aria-pressed={symbol===s} onClick={()=>{setSymbol(s);try{sessionStorage.setItem(memory,s)}catch{}}}>{s}</button>)}</div>
  <HomeChart ticket key={symbol} symbol={symbol} instrument={null} timeframe="5m" height={480}/>
 </section>;
}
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
 const prices=useZerionMarketStream(quotes.map(q=>q.instrumentId));
 return <section className="z-card z-board"><div className="z-row"><h2><Link href="/dashboard/markets">Markets<ArrowUpRight size={17}/></Link></h2><button className="z-icon" aria-label="Refresh markets" onClick={()=>reload(v=>v+1)}><RefreshCw size={18}/></button></div>
 {coreSymbols.map((s,i)=>{
  if(group!=="all"&&groupsToShow[Math.floor(i/2)]!==group)return null;
  const base=quotes.find(x=>x.source==="provider"&&key(x.symbol)===key(s)&&Number.isFinite(x.price)&&x.price>0);
  const tick=base?prices[base.instrumentId.toUpperCase()]:undefined;
  const q=base&&usableTick(tick,base.instrumentId)&&Date.parse(tick.timestamp)>=Date.parse(base.timestamp)?{...base,price:tick.price,timestamp:tick.timestamp,delayed:false,changePercent:base.previousClose>0?(tick.price/base.previousClose-1)*100:base.changePercent}:base;
  const fresh=q&&!q.delayed&&isRecentMarketEvent(q.timestamp);
  return <Link key={s} href={"/dashboard/charts?symbol="+encodeURIComponent(s)}><span className="z-code" aria-hidden="true">{["N","B","Au","€","₿","Ξ"][i]}</span><span><strong>{s}</strong><small>{i<2?"India · INR":i<4?"Forex · USD":"Crypto · USDT"}</small></span><span className="z-move" data-move={q?.changePercent?q.changePercent>0?"up":"down":undefined}>{q&&Number.isFinite(q.changePercent)?(q.changePercent>0?"+":"")+q.changePercent.toFixed(2)+"%":"—"}</span><span className="z-quote"><b>{q?q.price.toLocaleString("en-IN",{maximumFractionDigits:5}):"—"}</b><small>{fresh?"Live":q?"Last quote":loading?"Updating…":"No quote"}</small></span><ChevronRight size={16}/></Link>
 })}</section>
}
export function MobileHome({account,rate}:{account:PaperAccount|null;rate:PaperDisplayRate|null}){
 const {mode}=useTradingMode();
 const [hide,setHide]=useState(false);
 const [conversion,setConversion]=useState(rate);
 useEffect(()=>{if(!rate)return;const id=window.setTimeout(()=>setConversion(null),Math.max(0,Date.parse(rate.observedAt)+(rate.reference?4*86400000:20000)-Date.now()));return()=>clearTimeout(id)},[rate]);
 const money=(x:unknown)=>paperMoney(x,account?.currency??"INR",conversion);
 const [snapshot,update]=useState<{positions:PaperPosition[];account:PaperAccount}|null>(null);
 useEffect(()=>{
  if(mode!=="paper")return;
  const controller=new AbortController();
  let timer:number;
  async function sync(){
   try{
    if(document.hidden)return;
    const get=async(path:string)=>{const r=await fetch("/api/paper/"+path,{cache:"no-store",signal:controller.signal});if(!r.ok)throw Error();return (await r.json()).data};
    const positions=await get("positions"),balance=await get("account");
    if(!controller.signal.aborted&&Array.isArray(positions)&&balance?.id===account?.id&&balance?.id)update({positions,account:balance});
   }catch{if(!controller.signal.aborted)update(null)}
   finally{if(!controller.signal.aborted)timer=window.setTimeout(sync,8000)}
  }
  void sync();return()=>{controller.abort();clearTimeout(timer)};
 },[mode,account?.id]);
 const positions=snapshot?.positions??[];
 const ticks=useZerionMarketStream(positions.filter(p=>p.quantity).map(p=>p.instrumentId??""));
 const adjustment=positions.reduce((delta,p)=>{
   const key=p.instrumentId??"",q=ticks[key.toUpperCase()];
   if(!p.quantity||!usableTick(q,key))return delta;
   return delta+(q.price*(p.paperRate??1)-p.markPrice)*p.quantity;
 },0);
 const balance=snapshot?.account??account;
 const total=balance?balance.totalPnl+adjustment:null;
 const equity=money(balance?balance.equity+adjustment:null);
 return <main className="z-home">
 <div className="z-overview"><h1>Overview</h1><Link href="/dashboard/notifications" className="z-solid"><Bell size={17}/>Trade ideas</Link></div>
 <div className="z-account-stack">
 {mode==="paper"?<section className="z-card z-balance"><div className="z-row"><span>Paper balance</span><button className="z-icon" aria-label={hide?"Show balance":"Hide balance"} onClick={()=>setHide(v=>!v)}>{hide?<EyeOff size={19}/>:<Eye size={19}/>}</button></div>
 <h2 className="z-equity">{hide?"••••••":equity.primary}</h2>{!hide&&equity.secondary&&<p>{equity.secondary}</p>}
 {account?<div className="z-split"><span>Available<b>{hide?"••••":money(balance?.buyingPower).primary}</b></span><span>{adjustment?"Est. P&L":"Total P&L"}<b data-tone={hide||!total?undefined:total>0?"profit":"loss"}>{hide?"••••":money(total).primary}</b></span></div>:<button onClick={()=>location.reload()}>Retry</button>}
 <Link href="/dashboard/paper/account">Manage funds<ArrowUpRight size={16}/></Link></section>:<LiveTradingCommandCenter compact/>}
 {mode==="paper"&&<div className="z-actions"><Link className="z-solid" href="/dashboard/paper/order">Paper order<ArrowUpRight size={17}/></Link><Link className="z-solid" href="/dashboard/positions?mode=paper">Positions</Link></div>}
 <nav aria-label="Quick access" className="z-card zx-links">
 {([["markets/fno","Option chain",Layers],["ai","AI chat",MessageCircle],[mode==="live"?"live-trading/history":"paper/history","History",History],["risk","Risk limits",ShieldCheck],["charts","Charts",ChartCandlestick],["strategies","Strategies",ArrowUpRight]] as const).map(([to,title,Icon])=><Link key={to} href={"/dashboard/"+to}><Icon size={17}/>{title}</Link>)}
 </nav>
 </div>
 <MarketBoard/>
 <ChartPreview/>
 </main>
}
