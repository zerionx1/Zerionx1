"use client";
import { useEffect,useState } from "react";
export function IndianProviderHealthStrip(){
 const [state,setState]=useState<"checking"|"available"|"limited"|"unavailable">("checking");
 useEffect(()=>{
   let stopped=false;
   async function load(){
     try{const response=await fetch("/api/markets/provider-health",{cache:"no-store"});const body=await response.json();const d=body.data;
       if(!stopped)setState(!response.ok?"unavailable":d?.realtimeFeed?.status==="healthy"?"available":d?.historicalCandles?.status==="healthy"?"limited":"unavailable");
     }catch{if(!stopped)setState("unavailable")}
   }
   void load();const timer=setInterval(()=>{if(!document.hidden)void load()},60000);
   return()=>{stopped=true;clearInterval(timer)};
 },[]);
 const label=state==="checking"?"Checking market data":state==="available"?"Market data available":state==="limited"?"Live updates may be unavailable. Historical prices are available.":"Market data temporarily unavailable";
 return <p className="zx-market-status" data-state={state==="available"?"live":"history"} role="status">{label}</p>;
}
