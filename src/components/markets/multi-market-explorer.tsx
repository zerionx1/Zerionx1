"use client";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {MarketBoard} from "@/components/mobile/home";
import {coreSymbols} from "@/config/core-symbols";
import {GlobalMarketSearch} from "./global-market-search";
import {ZerionProviderChart} from "./zerion-provider-chart";

const groups=["all","india","forex","crypto"] as const;
export function MultiMarketExplorer(){
 const params=useSearchParams();
 const active=groups.find(x=>x===params.get("group"))??"all";
 const second=params.get("pair")==="1";
 function change(group:string,pair=false){
  history.pushState(null,"","?"+new URLSearchParams({group,pair:pair?"1":"0"}))
 }
 const start=(groups.indexOf(active)-1)*2;
 const pair=coreSymbols.slice(start,start+2);
 const symbol=pair[Number(second)]!;
 return <div className="z-library">
 <div className="z-mode zx-groups" role="group" aria-label="Markets">{groups.map((key,i)=><button key={key} aria-pressed={key===active} onClick={()=>{change(key)}}>{["All","India","Forex","Crypto"][i]}</button>)}</div>
 <GlobalMarketSearch key={active} all={active==="all"} scope={active==="all"?undefined:active}/>
 <MarketBoard key={active} group={active}/>
 {active!=="all"&&<>
 <section className="z-card z-library">
 <div className="z-row"><div className="z-mode">{pair.map((s,i)=><button key={s} aria-pressed={symbol===s} onClick={()=>change(active,!!i)}>{s}</button>)}</div>
 <Link href={"/dashboard/charts?symbol="+encodeURIComponent(symbol)}>Expand ↗</Link></div>
 <ZerionProviderChart key={symbol} instrument={null} symbol={symbol} timeframe="5m" height={490}/>
 </section>
 {active==="india"&&<Link href="/dashboard/markets/fno" className="z-solid">Nifty 50 &amp; Bank Nifty option chains</Link>}
 {active==="forex"&&<Link href="/dashboard/brokers" className="z-solid">Connect Exness MT5</Link>}

 </>}
 </div>
}
