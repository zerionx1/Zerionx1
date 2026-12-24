"use client";
import { useEffect, useState } from "react";
import { useTradingMode } from "@/components/mobile/trading-mode";
import { screenHistory } from "@/lib/activity/screen-history";

export default function ActivityPage(){
  const {owner}=useTradingMode();
  const [items,setItems]=useState<ReturnType<typeof screenHistory>>([]);
  useEffect(()=>{setItems(screenHistory(owner))},[owner]);
  return <main className="z-card"><h1>Recent activity</h1>
    <p>Screens opened in this session</p>
    {items.length===0?<p>No recent activity.</p>:<ol>{items.map(({section,at},i)=>
      <li className="z-row py-3" key={i}><strong>{section}</strong>
      <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString()}</time></li>)}</ol>}
  </main>
}
