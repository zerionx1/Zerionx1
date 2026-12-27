"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import {useTradingMode} from "@/components/mobile/trading-mode";
type Alert={id:string;symbol:string;price?:number;stop?:number};
export function ZerionCoreScanRuntime() {
  const {owner}=useTradingMode();
  const [alerts,update]=useState<Alert[]>([]);
  const seen=useRef(new Set<string>());
  const busy = useRef(false);

  useEffect(() => {
    let stopped = false;

    const run = async () => {
      if (stopped || document.hidden || busy.current || !navigator.onLine) return;
      busy.current = true;
      try {
        const response=await fetch("/api/agents/scan-now", {
          method: "POST",
          cache: "no-store",
        });
        if(!response.ok||stopped)return;
        const {data}=await response.json();
        if(stopped)return;
        const incoming:Alert[]=[...data.warnings,...data.ideas];
        const fresh=incoming.filter(a=>{
          const key=["zx",owner,a.id,a.stop?"warning":"idea"].join("-");
          if(seen.current.has(key))return false;
          seen.current.add(key);
          try{if(sessionStorage.getItem(key))return false;sessionStorage.setItem(key,"1")}catch{}
          return true;
        });
        if(fresh.length)update(old=>[...fresh,...old]);
      } catch {
        // The next cycle retries. No noisy transport notification is emitted.
      } finally {
        busy.current = false;
      }
    };

    void run();
    const timer = window.setInterval(() => void run(), 30000);
    const visible = () => {
      if (!document.hidden) void run();
    };
    const online = () => void run();

    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
    };
  }, [owner]);

  const alert=alerts[0];
  if(!alert)return null;
  const close=()=>update(rows=>rows.slice(1));
  return <aside role="alert" className="z-card zx-popup">
    <strong>{alert.symbol} · {alert.stop?"Possible reversal":"New setup"}</strong>
    {alert.stop&&<p>Price {alert.price} · stop {alert.stop}. Review the original setup. No opposite order was sent.</p>}
    <div className="z-row"><Link onClick={close} className="z-solid" href={alert.stop?"/dashboard/charts?symbol="+encodeURIComponent(alert.symbol):"/dashboard/notifications"}>{alert.stop?"Review chart":"Review idea"}</Link><button onClick={close}>Dismiss</button></div>
  </aside>;
}
