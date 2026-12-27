"use client";
import { useEffect, useMemo, useState } from "react";
import {useTradingMode} from "@/components/mobile/trading-mode";
import { RefreshCw } from "lucide-react";
import { ZerionProChart, type ChartPriceLine } from "@/components/charts/zerion-pro-chart";
import { useZerionMarketStream } from "@/hooks/use-zerion-market-stream";
import { mergeLiveQuoteIntoCandles } from "@/lib/market-data/live-candle-builder";
import { normalizeProviderCandles } from "@/lib/market-data/provider-candle-integrity";
import type { Candle, MarketInstrument, Timeframe } from "@/types/market";

type Props = { instrument:MarketInstrument|null; symbol:string; timeframe:Timeframe; height?:number; priceLines?:ChartPriceLine[]; onExitPriceLine?:(line:ChartPriceLine)=>void; exitBusyId?:string };
const identity=(value:string)=>value.trim().toUpperCase();
import {chartSearch,chartMatch} from "@/lib/market/core-chart";
const backed=(instrument:MarketInstrument)=>/^(upstox|coindcx|coindcx-futures|forex):/i.test(instrument.id)&&instrument.providerAvailability!=="unavailable";
export function ZerionProviderChart(props:Props) {
 return <ProviderChart key={JSON.stringify([props.instrument?.id??props.symbol,props.timeframe])} {...props}/>;
}
function ProviderChart({instrument,symbol,timeframe,height=700,priceLines=[],onExitPriceLine,exitBusyId}:Props) {
 const [resolved,setResolved]=useState<MarketInstrument|null>(instrument&&backed(instrument)?instrument:null);
 const {owner}=useTradingMode();
 useEffect(()=>{
  if(!owner||!resolved||location.pathname!=="/dashboard/charts")return;
  try{sessionStorage.setItem("zx-mode-"+owner+"-chart",new URLSearchParams({symbol:resolved.symbol,instrument:resolved.id,tf:timeframe}).toString())}catch{}
 },[resolved,owner,timeframe]);
 const [candles,setCandles]=useState<Candle[]>([]);
 const [loading,setLoading]=useState(true),[message,setMessage]=useState("Loading price history…"),[retry,setRetry]=useState(0);
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),5000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{
   const controller=new AbortController();
   async function load(){
     setLoading(true);
     try{
       let selected=instrument&&backed(instrument)?instrument:null;
       if(!selected){
         const response=await fetch(chartSearch(symbol),{cache:"no-store",signal:controller.signal});
         const body=await response.json();
         const rows=(body.data??[]) as MarketInstrument[];
         selected=chartMatch(rows,symbol)??null;
       }
       if(!selected)throw new Error("Instrument not available");
       if(controller.signal.aborted)return;
       setResolved(selected);
       const response=await fetch("/api/markets/"+encodeURIComponent(selected.id)+"/candles?timeframe="+encodeURIComponent(timeframe),{cache:"no-store",signal:controller.signal});
       const body=await response.json();
       if(!response.ok||identity(String(body.data?.instrumentId??""))!==identity(selected.id)||body.data?.timeframe!==timeframe)throw new Error("History unavailable");
       const rows=normalizeProviderCandles((body.data?.candles??[]) as Candle[]);
       if(!rows.length)throw new Error("No historical prices");
       if(!controller.signal.aborted){setCandles(rows);setMessage(body.data?.cached?"Saved price history":"Provider price history");}
     }catch{if(!controller.signal.aborted)setMessage(/^(XAUUSD|EURUSD)/i.test(symbol)?"MT5 prices unavailable. Check Exness in Brokers and search for the exact server symbol.":"Price history is temporarily unavailable. Try again.");}
     finally{if(!controller.signal.aborted)setLoading(false);}
   }
   void load();return()=>controller.abort();
 },[instrument,symbol,timeframe,retry]);
 const keys=useMemo(()=>resolved?[resolved.id]:[],[resolved]);
 const quotes=useZerionMarketStream(keys);
 const candidate=resolved?quotes[identity(resolved.id)]:undefined;
 const age=candidate?now-Date.parse(candidate.timestamp):Infinity;
 const fresh=Boolean(candidate&&resolved&&identity(candidate.instrumentId)===identity(resolved.id)&&!candidate.delayed&&age>=-1000&&age<=20000);
 const live=fresh?candidate:undefined;
 // REST marks can be closing snapshots; display the price but never manufacture a new candle from one.
 useEffect(()=>{if(live?.transport==="stream")setCandles(current=>current.length?mergeLiveQuoteIntoCandles(current,live,timeframe):current)},[live,timeframe]);
 // Reload actual provider candles on the selected timeframe, including when streaming is unavailable.
 useEffect(()=>{if(!resolved)return;const timer=setInterval(()=>{if(!document.hidden)setRetry(v=>v+1)},timeframe==="1m"?60000:120000);return()=>clearInterval(timer)},[resolved,timeframe]);
 if(!candles.length)return <div className="panel p-6 text-center" role="status"><p>{loading?"Loading chart…":message}</p><button className="zx-secondary-action mt-3" disabled={loading} onClick={()=>setRetry(v=>v+1)}>Try again</button></div>;
 const dataState=live?.transport==="stream"?"Live":live?"Recent quote":"Last available prices";
 return <div className="space-y-2">
   <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="zx-market-status" data-state={live?.transport==="stream"?"live":"history"}>{dataState} · {candles.length} candles</span>
   <button className="zx-secondary-action" disabled={loading} onClick={()=>setRetry(v=>v+1)}><RefreshCw className="mr-2 h-4 w-4"/>{loading?"Updating…":"Refresh"}</button></div>
   <ZerionProChart candles={candles} symbol={resolved?.symbol??symbol} timeframe={timeframe} livePrice={live?.price??candles.at(-1)?.close??null} priceLines={priceLines} instrumentId={resolved?.id??symbol} height={height} onExitPriceLine={onExitPriceLine} exitBusyId={exitBusyId}/>
 </div>;
}
